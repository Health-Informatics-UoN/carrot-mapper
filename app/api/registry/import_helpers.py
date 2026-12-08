"""
Helpers for registry imports, shared by registry.services (submitting uploads
and direct publishes), registry.serializers and registry.views.
"""

from django.db import connection
from django.utils import timezone

from registry.models import ImportJob, ImportJobStatus, Origin
from registry.validation import ValidationReport

# Shown to the submitter when a job's file couldn't be stored or its DAG run
# couldn't be started (also registry.services.WorkerUnavailable's message).
IMPORT_NOT_STARTED = "The registry import could not be started, please try again later."


def job_set_identity(job: ImportJob) -> tuple[str, str]:
    """
    The (set_uri, set_version) a job imports, as far as it's known before it
    finishes: from an upload's file, or a direct publish's overrides.
    """
    params = job.params or {}
    overrides = params.get("overrides") or {}
    set_uri = params.get("set_uri") or overrides.get("set_uri") or ""
    set_version = params.get("set_version") or overrides.get("set_version") or ""
    return str(set_uri), str(set_version)


def fail_unstarted_job(job: ImportJob) -> None:
    """Mark a job FAILED whose file couldn't be stored or whose run couldn't start."""
    job.status = ImportJobStatus.FAILED
    job.error_message = IMPORT_NOT_STARTED
    job.finished_at = timezone.now()
    job.save(update_fields=["status", "error_message", "finished_at"])


def is_same_upload(job: ImportJob, report: ValidationReport, user, status) -> bool:
    """Whether ``job`` imports this user's same file with the same status."""
    return (
        job.submitted_by_id == user.pk
        and job.params.get("sha256") == report.sha256
        and job.params.get("overrides", {}).get("status") == status
    )


def lock_set_identity(set_uri: str) -> None:
    """
    Serialise submissions of one set_uri until the transaction ends, so two
    requests can't both pass the checks. The key differs from the DAG's load
    lock: a request must not wait for a long-running load.
    """
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
            [f"registry-submit:{set_uri}"],
        )


def add_in_flight_conflict(report: ValidationReport, job: ImportJob) -> None:
    report.error(
        "version_in_flight",
        f"Version {report.set_version!r} of this mapping set is already being "
        f"imported (job {job.id})",
        column="mapping_set_version",
    )


def earlier_upload_with_key(user, idempotency_key: str) -> ImportJob | None:
    """The user's upload sent with this Idempotency-Key, unless it failed."""
    return (
        ImportJob.objects.filter(
            submitted_by=user,
            origin_id=Origin.SSSOM_UPLOAD,
            params__idempotency_key=idempotency_key,
        )
        .exclude(status=ImportJobStatus.FAILED)
        .order_by("created_at")
        .first()
    )
