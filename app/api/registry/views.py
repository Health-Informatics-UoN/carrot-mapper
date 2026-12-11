import logging
from importlib.metadata import version

from api.mixins import ScanReportPermissionMixin
from api.paginations import CustomPagination
from django.conf import settings
from django.db.models import (
    Count,
    IntegerField,
    OuterRef,
    Prefetch,
    Q,
    QuerySet,
    Subquery,
)
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from mapping.models import ScanReport
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.generics import GenericAPIView, ListAPIView, RetrieveAPIView
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.reverse import reverse
from services.storage_service import StorageService

from registry.download_helpers import StorageUnavailable, sssom_download_filename
from registry.filters import (
    ImportJobFilter,
    MappingFilter,
    MappingSetFilter,
    RelevanceOrderingFilter,
    TermFilter,
    version_order,
)
from registry.import_helpers import job_set_identity
from registry.models import (
    ImportJob,
    License,
    Mapping,
    MappingJustification,
    MappingSet,
    Predicate,
    Status,
)
from registry.permissions import (
    CanManageMappingSetVersion,
    published_mappings,
    published_terms,
    visible_import_jobs,
    visible_mapping_sets,
    visible_series,
)
from registry.serializers import (
    ImportJobSerializer,
    LicenseSerializer,
    MappingJustificationSerializer,
    MappingSerializer,
    MappingSetDetailSerializer,
    MappingSetListSerializer,
    MappingSetSeriesSerializer,
    MappingSetWithdrawSerializer,
    PredicateSerializer,
    RegistryImportAcceptedSerializer,
    RegistryPublishVersionsSerializer,
    RegistryUploadAcceptedSerializer,
    RegistryUploadCheckSerializer,
    RegistryUploadSerializer,
    RegistryUploadValidationSerializer,
    ScanReportRegistryPublishSerializer,
    TermSerializer,
)
from registry.services import (
    UploadRejected,
    dry_run_upload,
    next_versions,
    publish_mapping_set,
    submit_direct_publish,
    submit_upload,
    withdraw_mapping_set,
)

logger = logging.getLogger(__name__)

storage_service = StorageService()

# ---------------------------------------------------------------------------
# Write
# ---------------------------------------------------------------------------


MAX_IDEMPOTENCY_KEY_LENGTH = 255


class ScanReportRegistryPublishView(ScanReportPermissionMixin, GenericAPIView):
    """
    Publish a scan report's mappings to the Carrot Mapping Registry.

    GET returns the set's latest version, the version each release type
    would publish, and the scan report's latest publish job. POST (edit or
    admin rights on the scan report) publishes the next version of the chosen
    release type. The import runs asynchronously: poll GET for its status.
    """

    queryset = ScanReport.objects.all()
    serializer_class = ScanReportRegistryPublishSerializer
    http_method_names = ["get", "post"]

    @extend_schema(responses={200: RegistryPublishVersionsSerializer})
    def get(self, request, *args, **kwargs):
        return Response(
            RegistryPublishVersionsSerializer(next_versions(self.scan_report)).data
        )

    @extend_schema(
        request=ScanReportRegistryPublishSerializer,
        responses={202: RegistryImportAcceptedSerializer},
    )
    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        job, _ = submit_direct_publish(
            scan_report=self.scan_report,
            user=request.user,
            metadata=serializer.validated_data,
            mapper_version=version("api"),
        )

        return Response(
            RegistryImportAcceptedSerializer(
                {
                    "import_job_id": job.id,
                    "status": job.status,
                    "set_version": job.params["overrides"]["set_version"],
                }
            ).data,
            status=status.HTTP_202_ACCEPTED,
        )


class MappingSetStatusView(GenericAPIView):
    """
    Base for the endpoints that move a version of a mapping set through its
    lifecycle. 404 if the caller may not see the version, or it isn't in the
    URL's set.
    """

    serializer_class = MappingSetDetailSerializer
    permission_classes = [IsAuthenticated, CanManageMappingSetVersion]
    http_method_names = ["post"]

    def get_queryset(self):
        return version_detail_queryset(self)

    def updated_response(self) -> Response:
        return Response(
            self.get_serializer(self.get_queryset().get(pk=self.kwargs["pk"])).data
        )


class MappingSetPublishView(MappingSetStatusView):
    """
    Publish a draft mapping set. For its publisher, the owner of its mapping set, and registry admins.
    """

    @extend_schema(
        request=None,
        responses={
            200: MappingSetDetailSerializer,
            409: OpenApiResponse(
                description="Not a draft, or its import has not finished."
            ),
        },
    )
    def post(self, request, *args, **kwargs):
        mapping_set = self.get_object()
        publish_mapping_set(mapping_set.pk, request.user)
        return self.updated_response()


class MappingSetWithdrawView(MappingSetStatusView):
    """
    Withdraw a published mapping set. For its publisher, the owner of its mapping set, and registry admins.

    The set stays available by id and for download, with the reason given, but
    leaves default listings and search. Sets are never deleted.
    """

    @extend_schema(
        request=MappingSetWithdrawSerializer,
        responses={
            200: MappingSetDetailSerializer,
            409: OpenApiResponse(
                description="Not published, or its import has not finished."
            ),
        },
    )
    def post(self, request, *args, **kwargs):
        mapping_set = self.get_object()
        serializer = MappingSetWithdrawSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        withdraw_mapping_set(
            mapping_set.pk, request.user, serializer.validated_data["reason"]
        )
        return self.updated_response()


class ImportValidateView(GenericAPIView):
    """
    Check an SSSOM file without importing it.

    Runs the same quick checks as `POST imports/`: the metadata and the first
    rows. Nothing is stored. The full file is checked during the import.
    """

    serializer_class = RegistryUploadCheckSerializer
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser]
    http_method_names = ["post"]

    @extend_schema(
        request={"multipart/form-data": RegistryUploadCheckSerializer},
        responses={200: RegistryUploadValidationSerializer},
    )
    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        report = dry_run_upload(serializer.validated_data["file"], request.user)
        return Response(RegistryUploadValidationSerializer(report.as_dict()).data)


class SSSOMImportView(ListAPIView):
    """
    Upload an SSSOM file to the registry (POST), or list the caller's own
    imports, newest first (GET).

    A POST checks the file's metadata, stores it and starts the import,
    returning the job to poll at imports/{id}/. Repeating an upload that is
    still being imported returns the same job, as does repeating an
    `Idempotency-Key`. The GET list is for finding jobs again without their
    id (a "My imports" page, or a client that lost the POST's response).
    """

    serializer_class = ImportJobSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = CustomPagination
    parser_classes = [MultiPartParser]
    filter_backends = [DjangoFilterBackend]
    filterset_class = ImportJobFilter

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ImportJob.objects.none()
        return ImportJob.objects.filter(
            submitted_by=self.request.user
        ).prefetch_related("mapping_sets__series")

    @extend_schema(
        request={"multipart/form-data": RegistryUploadSerializer},
        parameters=[
            OpenApiParameter(
                "Idempotency-Key",
                str,
                OpenApiParameter.HEADER,
                description="Makes retrying this upload safe.",
            )
        ],
        responses={
            202: RegistryUploadAcceptedSerializer,
            400: RegistryUploadValidationSerializer,
            409: RegistryUploadValidationSerializer,
            503: OpenApiResponse(description="The import could not be started."),
        },
    )
    def post(self, request, *args, **kwargs):
        serializer = RegistryUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        idempotency_key = request.headers.get("Idempotency-Key", "").strip()
        if len(idempotency_key) > MAX_IDEMPOTENCY_KEY_LENGTH:
            raise ValidationError({"Idempotency-Key": "This header is too long."})
        try:
            job, report, _ = submit_upload(
                serializer.validated_data["file"],
                request.user,
                serializer.validated_data["status"],
                serializer.validated_data["terms_version"],
                idempotency_key,
            )
        except UploadRejected as rejected:
            return Response(
                RegistryUploadValidationSerializer(rejected.report.as_dict()).data,
                status=rejected.status_code,
            )
        location = reverse("registry-import-detail", kwargs={"pk": job.pk})
        return Response(
            RegistryUploadAcceptedSerializer(
                {
                    "import_job_id": job.id,
                    "status": job.status,
                    "set_uri": job_set_identity(job)[0],
                    "set_version": job_set_identity(job)[1],
                    "issues": report.as_dict()["issues"],
                }
            ).data,
            status=status.HTTP_202_ACCEPTED,
            headers={"Location": location},
        )


class ImportJobDetailView(RetrieveAPIView):
    """
    One registry import, for polling after a publish.

    Visible to its submitter and to registry admins. `mapping_set` is set once
    the import has succeeded.
    """

    serializer_class = ImportJobSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return visible_import_jobs(self.request.user).prefetch_related(
            "mapping_sets__series"
        )


# ---------------------------------------------------------------------------
# Read: discovery, search, filter
#
# Reads are public; visibility by set status is defined in
# registry/permissions.py.
# ---------------------------------------------------------------------------


def _count_mappings(field: str = "pk", distinct: bool = False) -> Coalesce:
    """Correlated COUNT over a set's mappings (avoids GROUP BY on the outer query)."""
    counts = (
        Mapping.objects.filter(mapping_set=OuterRef("pk"))
        .order_by()
        .values("mapping_set")
        .annotate(n=Count(field, distinct=distinct))
        .values("n")
    )
    return Coalesce(Subquery(counts, output_field=IntegerField()), 0)


def _count_published_versions() -> Coalesce:
    """Correlated COUNT of PUBLISHED versions in a set's series."""
    counts = (
        MappingSet.objects.filter(
            series_id=OuterRef("series_id"), status_id=Status.PUBLISHED
        )
        .order_by()
        .values("series_id")
        .annotate(n=Count("pk"))
        .values("n")
    )
    return Coalesce(Subquery(counts, output_field=IntegerField()), 0)


class PublicReadMixin:
    permission_classes = [AllowAny]


class MappingSetListView(PublicReadMixin, ListAPIView):
    """
    List and search mapping sets.

    Only PUBLISHED sets are listed unless `status` is given. With `q`, results
    are ordered by relevance (exact set_uri, then title prefix, then fuzzy
    match) unless `ordering` is given.
    """

    serializer_class = MappingSetListSerializer
    pagination_class = CustomPagination
    filter_backends = [DjangoFilterBackend, RelevanceOrderingFilter]
    filterset_class = MappingSetFilter
    ordering_fields = [
        "title",
        "set_version",
        "created_at",
        "published_at",
        "publication_date",
        "mapping_count",
        "version_count",
        "license_id",
        "publisher__username",
    ]
    ordering = ["-published_at", "-created_at"]

    def get_queryset(self):
        return (
            visible_mapping_sets(self.request.user)
            .select_related("series", "publisher")
            .annotate(
                mapping_count=_count_mappings(),
                version_count=_count_published_versions(),
            )
        )


def visible_versions_of_series(view) -> QuerySet[MappingSet]:
    """The versions ``view``'s user may see of the series in its URL."""
    if getattr(view, "swagger_fake_view", False):
        return MappingSet.objects.none()
    return visible_mapping_sets(view.request.user).filter(
        series_id=view.kwargs["series_pk"]
    )


class MappingSetSeriesDetailView(PublicReadMixin, RetrieveAPIView):
    """
    A mapping set: its set_uri and the versions the caller may see, highest
    version first. 404 if the caller may see none of its versions.
    """

    serializer_class = MappingSetSeriesSerializer
    lookup_url_kwarg = "series_pk"

    def get_queryset(self):
        user = self.request.user
        return visible_series(user).prefetch_related(
            Prefetch(
                "versions",
                queryset=visible_mapping_sets(user)
                .select_related("series", "publisher")
                .order_by(version_order().desc(), "-created_at", "-pk"),
                to_attr="visible_versions",
            )
        )


def version_detail_queryset(view) -> QuerySet[MappingSet]:
    """The versions of the URL's series ``view``'s user may see, with counts."""
    return (
        visible_versions_of_series(view)
        .select_related("import_job", "series")
        .annotate(
            mapping_count=_count_mappings(),
            subject_count=_count_mappings("subject", distinct=True),
            object_count=_count_mappings("object", distinct=True),
        )
    )


class MappingSetDetailView(PublicReadMixin, RetrieveAPIView):
    """One version of a mapping set: metadata, curie_map, counts and provenance."""

    serializer_class = MappingSetDetailSerializer

    def get_queryset(self):
        return (
            visible_versions_of_series(self)
            .select_related("import_job", "series", "publisher")
            .annotate(
                mapping_count=_count_mappings(),
                subject_count=_count_mappings("subject", distinct=True),
                object_count=_count_mappings("object", distinct=True),
            )
        )


class MappingSetDownloadView(PublicReadMixin, GenericAPIView):
    """
    Download a mapping set's SSSOM file.

    Streams the stored file (the uploaded original, or the file built by a
    direct publish) unchanged, so the download is lossless. Same visibility
    as the set itself: PUBLISHED and WITHDRAWN for everyone, DRAFT for the
    submitter and registry admins.
    """

    def get_queryset(self):
        return visible_versions_of_series(self)

    @extend_schema(
        responses={
            (200, "text/tab-separated-values"): OpenApiResponse(
                response=OpenApiTypes.BINARY, description="The SSSOM TSV file."
            ),
            404: OpenApiResponse(description="Set not found or has no file."),
            503: OpenApiResponse(description="Storage unavailable."),
        }
    )
    def get(self, request, *args, **kwargs):
        mapping_set = self.get_object()
        if not mapping_set.file_key:
            raise NotFound("This mapping set has no SSSOM file.")

        try:
            content = storage_service.get_file(
                mapping_set.file_key, settings.REGISTRY_SSSOM_CONTAINER
            )
        except Exception as e:
            logger.exception(
                "Failed to read SSSOM file %s for mapping set %s",
                mapping_set.file_key,
                mapping_set.pk,
            )
            raise StorageUnavailable() from e

        response = HttpResponse(
            content, content_type="text/tab-separated-values; charset=utf-8"
        )
        response["Content-Disposition"] = (
            f'attachment; filename="{sssom_download_filename(mapping_set)}"'
        )
        return response


class MappingQuerysetMixin:
    serializer_class = MappingSerializer
    pagination_class = CustomPagination
    filter_backends = [DjangoFilterBackend, RelevanceOrderingFilter]
    filterset_class = MappingFilter
    ordering_fields = [
        "id",
        "confidence",
        "mapping_date",
        "subject__label",
        "subject__canonical_iri",
        "object__label",
        "object__canonical_iri",
        "object__prefix",
        "predicate_id",
        "mapping_justification_id",
        "mapping_set__title",
        "mapping_set__set_version",
        "mapping_set__object_source",
        "mapping_set__license_id",
        "mapping_set__published_at",
        "mapping_set__publisher__username",
    ]
    ordering = ["id"]

    def list(self, request, *args, **kwargs):
        """
        Pick the page's ids first, then load just those rows with their
        relations.

        The full select_related() join is nine relations, past Postgres's
        join_collapse_limit, so with it in the filtering query the planner
        can't reorder the joins and often builds the join for every published
        mapping before filtering or sorting (seconds for a label search or a
        sort by set title). Choosing ids needs only the joins the filters
        and ordering use.
        """
        queryset = self.filter_queryset(self.get_queryset())
        page_ids = self.paginate_queryset(queryset.values_list("pk", flat=True))
        if page_ids is None:
            page_ids = list(queryset.values_list("pk", flat=True))
        rows = self.with_related(Mapping.objects.filter(pk__in=page_ids)).in_bulk()
        data = self.get_serializer([rows[pk] for pk in page_ids], many=True).data
        if self.paginator is None:
            return Response(data)
        return self.get_paginated_response(data)

    @staticmethod
    def with_related(qs):
        return qs.select_related(
            "subject",
            "predicate",
            "object",
            "mapping_justification",
            "mapping_set",
            "mapping_set__series",
            "mapping_set__publisher",
        )


class MappingListView(PublicReadMixin, MappingQuerysetMixin, ListAPIView):
    """
    Cross-set mapping search over PUBLISHED mapping sets.

    `q` fuzzy-matches subject and object labels and CURIEs; `subject_id` and
    `object_id` match a CURIE exactly. Check `predicate_modifier`: "Not"
    negates the mapping.
    """

    def get_queryset(self):
        return published_mappings()


class MappingDetailView(PublicReadMixin, RetrieveAPIView):
    """
    One mapping. Same visibility as its mapping set: PUBLISHED and WITHDRAWN
    for everyone, DRAFT for the submitter and registry admins.
    """

    serializer_class = MappingSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Mapping.objects.none()
        return MappingQuerysetMixin.with_related(
            Mapping.objects.filter(
                mapping_set__in=visible_mapping_sets(self.request.user)
            )
        )


class MappingSetMappingsView(PublicReadMixin, MappingQuerysetMixin, ListAPIView):
    """Mappings inside one mapping set (any status the caller may see)."""

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Mapping.objects.none()
        mapping_set = get_object_or_404(
            visible_versions_of_series(self),
            pk=self.kwargs["pk"],
        )
        return Mapping.objects.filter(mapping_set=mapping_set)


class TermListView(PublicReadMixin, ListAPIView):
    """
    Term search and autocomplete, over terms used in PUBLISHED mapping sets.

    With `q`, results are ordered by relevance (exact CURIE, then prefix, then
    fuzzy match) unless `ordering` is given.
    """

    serializer_class = TermSerializer
    pagination_class = CustomPagination
    filter_backends = [DjangoFilterBackend, RelevanceOrderingFilter]
    filterset_class = TermFilter
    ordering_fields = ["canonical_iri", "label"]
    ordering = ["canonical_iri"]

    def get_queryset(self):
        return published_terms()


class TermDetailView(PublicReadMixin, RetrieveAPIView):
    serializer_class = TermSerializer

    def get_queryset(self):
        return published_terms()


class TermMappingsView(PublicReadMixin, MappingQuerysetMixin, ListAPIView):
    """Every published mapping where the term is the subject or the object."""

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Mapping.objects.none()
        term = get_object_or_404(published_terms(), pk=self.kwargs["pk"])
        return published_mappings().filter(Q(subject=term) | Q(object=term))


class PredicateListView(PublicReadMixin, ListAPIView):
    """SSSOM predicates accepted by the registry (unpaginated)."""

    serializer_class = PredicateSerializer
    queryset = Predicate.objects.order_by("-is_recommended", "predicate_id")


class MappingJustificationListView(PublicReadMixin, ListAPIView):
    """SEMAPV mapping justifications accepted by the registry (unpaginated)."""

    serializer_class = MappingJustificationSerializer
    queryset = MappingJustification.objects.order_by("justification_id")


class LicenseListView(PublicReadMixin, ListAPIView):
    """Licences a mapping set can be published under (unpaginated)."""

    queryset = License.objects.filter(is_deprecated=False).order_by("label", "id")
    serializer_class = LicenseSerializer
    pagination_class = None
