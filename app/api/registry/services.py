import logging
from typing import Any

from activity_log.models import ScopeType, Verb
from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import F, QuerySet
from django.utils import timezone
from mapping.models import MappingRule, ScanReport
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from services.activity_log import record as record_activity
from services.worker_service import get_worker_service

from registry.models import (
    CARROT_MAPPING_SET_NAMESPACE,
    REGISTRY_TERMS_VERSION,
    ImportJob,
    ImportJobStatus,
    MappingSet,
    MappingSetSeries,
    Origin,
    Status,
)
from registry.versions import NotSemVer, ReleaseType, bump, latest_semver

logger = logging.getLogger(__name__)

worker_service = get_worker_service()


class PublishConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = "conflict"


class WorkerUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "The registry import could not be started, please try again later."
    default_code = "worker_unavailable"


def scan_report_set_uri(scan_report: ScanReport) -> str:
    return f"{CARROT_MAPPING_SET_NAMESPACE}{scan_report.uuid}"


def scan_report_has_publishable_mappings(scan_report: ScanReport) -> bool:
    """Only *_concept_id rules become SSSOM rows (see airflow rules_export/sssom.py)."""
    return MappingRule.objects.filter(
        scan_report=scan_report, omop_field__field__endswith="_concept_id"
    ).exists()


def latest_set_version(scan_report: ScanReport) -> str | None:
    """
    The highest version of the scan report's mapping set, any status (a
    withdrawn or draft version still holds its number). Raises
    PublishConflict if a version isn't SemVer, as the next one can't be derived.
    """
    versions = MappingSet.objects.filter(
        series__set_uri=scan_report_set_uri(scan_report)
    ).values_list("set_version", flat=True)
    try:
        return latest_semver(versions)
    except NotSemVer as e:
        logger.exception(
            "Non-SemVer mapping set version encountered while deriving next version."
        )
        raise PublishConflict(
            {
                "detail": "This mapping set has a non-SemVer version, so the next version can't be derived."
            }
        ) from e


def _publish_jobs(scan_report: ScanReport) -> QuerySet[ImportJob]:
    return ImportJob.objects.filter(
        origin_id=Origin.CARROT_DIRECT_PUBLISH,
        params__scan_report_id=scan_report.pk,
    )


def in_flight_publish_job(scan_report: ScanReport) -> ImportJob | None:
    """The scan report's PENDING or RUNNING publish, if any (at most one)."""
    return (
        _publish_jobs(scan_report)
        .filter(status__in=[ImportJobStatus.PENDING, ImportJobStatus.RUNNING])
        .first()
    )


def latest_publish_job(scan_report: ScanReport) -> ImportJob | None:
    """The in-flight publish, else the one that finished most recently."""
    return in_flight_publish_job(scan_report) or (
        _publish_jobs(scan_report)
        .order_by(F("finished_at").desc(nulls_last=True))
        .first()
    )


def next_versions(scan_report: ScanReport) -> dict[str, Any]:
    """
    The set's series id (None before the first publish), its latest version
    and the version each release type would publish.
    """
    latest = latest_set_version(scan_report)
    return {
        "series_id": MappingSetSeries.objects.filter(
            set_uri=scan_report_set_uri(scan_report)
        )
        .values_list("id", flat=True)
        .first(),
        "latest_version": latest,
        "next_versions": {
            release_type: bump(latest, release_type)
            for release_type in ReleaseType.values
        },
        "latest_job": latest_publish_job(scan_report),
    }


def submit_direct_publish(
    scan_report: ScanReport,
    user: User,
    metadata: dict[str, Any],
    mapper_version: str,
) -> tuple[ImportJob, bool]:
    """
    Queue a scan report's mappings for import into the registry.

    The version is the next SemVer of ``metadata["release_type"]`` after the
    set's highest version (1.0.0 for the first publish).

    Creates a PENDING ImportJob and triggers the registry import DAG, which
    builds the SSSOM file from the scan report and loads it. Returns
    ``(job, created)``; ``created`` is False when an identical publish is
    already in flight and that job is returned instead.

    Raises ValidationError (400) if there is nothing to publish,
    PublishConflict (409) if an existing version isn't SemVer or a different
    publish of the scan report is in flight, and WorkerUnavailable (503) if
    the DAG cannot be triggered (the job is then marked FAILED).
    """
    set_uri = scan_report_set_uri(scan_report)

    with transaction.atomic():
        # Serialises concurrent publishes of the same scan report, so two
        # requests can't both pass the checks below.
        ScanReport.objects.select_for_update().filter(pk=scan_report.pk).first()

        if not scan_report_has_publishable_mappings(scan_report):
            raise ValidationError(
                {"detail": "This scan report has no concept mappings to publish."}
            )
        # The set's owner decides who may add versions to it (the
        # registry_import DAG checks this again when it loads the file).
        # Checked before deriving the version: another publisher's set may
        # use non-SemVer versions, which would otherwise mask this conflict.
        series = MappingSetSeries.objects.filter(set_uri=set_uri).first()
        if series is not None and series.source_scan_report_id != scan_report.pk:
            raise PublishConflict(
                {
                    "detail": "This mapping set's identifier is already used by "
                    "a mapping set that was not published from this scan report."
                }
            )

        # A blank title or description keeps the set's first version's.
        title = metadata.get("title", "")
        description = metadata.get("description", "")
        first = (
            MappingSet.objects.filter(series=series)
            .order_by("created_at")
            .values("title", "description")
            .first()
            if series is not None
            else None
        )
        if first is not None:
            title, description = first["title"], first["description"]
        elif not title:
            raise ValidationError(
                {"title": ["A title is required for the first publish."]}
            )

        set_version = bump(latest_set_version(scan_report), metadata["release_type"])
        overrides = {
            "set_uri": set_uri,
            "set_version": set_version,
            "title": title,
            "description": description,
            "license": metadata["license"].pk,
            "status": metadata["status"],
            "include_author_orcid_ids": metadata.get("include_author_orcid_ids", False),
        }
        if MappingSet.objects.filter(
            series__set_uri=set_uri, set_version=set_version
        ).exists():
            raise PublishConflict(
                {
                    "detail": f"Version '{set_version}' of this mapping set "
                    "already exists. Publish a new version instead."
                }
            )

        # One publish per scan report at a time: the next version is derived
        # from the loaded ones, so a second publish would get the same number.
        in_flight = in_flight_publish_job(scan_report)
        if in_flight:
            if in_flight.params.get("overrides") == overrides:
                return in_flight, False
            in_flight_version = in_flight.params.get("overrides", {}).get("set_version")
            raise PublishConflict(
                {
                    "detail": f"Version '{in_flight_version}' of this mapping set "
                    "is already being published. Try again once it has finished.",
                    "import_job_id": str(in_flight.id),
                }
            )

        params = {
            "origin": Origin.CARROT_DIRECT_PUBLISH,
            "scan_report_id": scan_report.pk,
            "user_id": user.pk,
            # recorded as mapping_tool_version in the generated SSSOM file
            "mapper_version": mapper_version,
            "overrides": overrides,
        }
        # The serializer only lets a publish through once the user has
        # accepted the terms. Kept out of overrides, which go to the DAG.
        job = ImportJob.objects.create(
            submitted_by=user,
            origin_id=Origin.CARROT_DIRECT_PUBLISH,
            params=params,
            terms_version=REGISTRY_TERMS_VERSION,
            terms_accepted_at=timezone.now(),
        )

    # Triggered after commit so the DAG can always see the job row.
    try:
        dag_run_id = worker_service.trigger_registry_import(
            {"import_job_id": str(job.id), **params}
        )
    except Exception as e:
        logger.exception("Failed to trigger registry import for job %s", job.id)
        job.status = ImportJobStatus.FAILED
        job.error_message = f"Failed to trigger the registry import: {e}"
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "error_message", "finished_at"])
        raise WorkerUnavailable() from e

    # update_fields so a DAG that has already set the job RUNNING isn't overwritten.
    job.dag_run_id = dag_run_id or ""
    job.save(update_fields=["dag_run_id"])

    record_activity(
        scope_type=ScopeType.SCAN_REPORT,
        scope_id=scan_report.pk,
        verb=Verb.REGISTRY_PUBLISH_REQUESTED,
        actor=user,
        object_type="registryimportjob",
        detail={"title": overrides["title"], "set_version": set_version},
    )

    return job, True


def _lock_finished_mapping_set(mapping_set_id) -> MappingSet:
    """
    Lock a set whose import has finished, for a status change. Call in a
    transaction.

    The registry_import DAG writes the set's status while the job runs, so a
    set is only ours to change once the job has SUCCEEDED. finalize updates the
    set and the job in one transaction, so the job is read after taking the
    lock, to see the result of a finalize that held it.
    """
    mapping_set = MappingSet.objects.select_for_update().get(pk=mapping_set_id)
    if mapping_set.import_job_id:
        job_status = (
            ImportJob.objects.filter(pk=mapping_set.import_job_id)
            .values_list("status", flat=True)
            .first()
        )
        if job_status != ImportJobStatus.SUCCEEDED:
            raise PublishConflict(
                {"detail": "This mapping set's import has not finished."}
            )
    return mapping_set


def publish_mapping_set(mapping_set_id, user: User) -> None:
    """DRAFT -> PUBLISHED. Raises PublishConflict (409) from any other state."""
    with transaction.atomic():
        mapping_set = _lock_finished_mapping_set(mapping_set_id)
        if mapping_set.status_id != Status.DRAFT:
            raise PublishConflict(
                {"detail": "Only a draft mapping set can be published."}
            )
        mapping_set.status_id = Status.PUBLISHED
        mapping_set.published_at = timezone.now()
        mapping_set.save(update_fields=["status", "published_at"])
    logger.info("User %s published mapping set %s", user.pk, mapping_set_id)


def withdraw_mapping_set(mapping_set_id, user: User, reason: str) -> None:
    """
    PUBLISHED -> WITHDRAWN. The set stays resolvable by id but leaves search.
    Raises PublishConflict (409) from any other state.
    """
    with transaction.atomic():
        mapping_set = _lock_finished_mapping_set(mapping_set_id)
        if mapping_set.status_id != Status.PUBLISHED:
            raise PublishConflict(
                {"detail": "Only a published mapping set can be withdrawn."}
            )
        mapping_set.status_id = Status.WITHDRAWN
        mapping_set.withdrawn_at = timezone.now()
        mapping_set.withdrawn_by = user
        mapping_set.withdrawal_reason = reason
        mapping_set.save(
            update_fields=[
                "status",
                "withdrawn_at",
                "withdrawn_by",
                "withdrawal_reason",
            ]
        )
    logger.info("User %s withdrew mapping set %s", user.pk, mapping_set_id)
