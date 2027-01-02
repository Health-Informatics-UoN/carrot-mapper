import datetime
import logging
import os
import random
import string
from importlib.metadata import version
from typing import Any, Optional

from activity_log.models import ScopeType, Verb
from data.models import Concept, Vocabulary
from datasets.serializers import DataPartnerSerializer
from django.contrib.auth.models import User
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import cache_page
from django.views.decorators.vary import vary_on_cookie
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from jobs.models import Job, JobStage, StageStatus
from mapping.models import (
    DataDictionary,
    DataPartner,
    MappingRecommendation,
    MappingRule,
    OmopField,
    Project,
    ScanReport,
    ScanReportConcept,
    ScanReportField,
    ScanReportTable,
    ScanReportTableFieldMapping,
    ScanReportValue,
    TableRole,
    UploadStatus,
)
from mapping.permissions import SCAN_REPORT_QUERIES, get_user_permissions_on_scan_report
from projects.serializers import ProjectNameSerializer
from rest_framework import status, viewsets
from rest_framework.exceptions import ParseError, PermissionDenied
from rest_framework.filters import OrderingFilter
from rest_framework.generics import GenericAPIView
from rest_framework.mixins import (
    CreateModelMixin,
    DestroyModelMixin,
    ListModelMixin,
    RetrieveModelMixin,
    UpdateModelMixin,
)
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from services.activity_log import record as record_activity
from services.data_dictionary_service import store_data_dictionary_entries
from services.column_uses import (
    AutoMappingRunning,
    change_uses,
    describe_columns,
    has_column_uses,
    is_locked,
    locked_message,
)
from services.rules import (
    NO_MATCHING_CONCEPT_ID,
    PERSON_DOMAINS,
    _find_destination_table,
    save_mapping_rules,
    value_mapped_field,
)
from services.rules_export import (
    get_mapping_rules_json,
    get_mapping_rules_list,
    make_dag,
)
from services.scan_report_build import (
    bulk_create_fields,
    bulk_create_tables,
    bulk_create_values,
)
from services.storage_service import StorageService
from services.table_field_mappings import allowed_fields, export_problems
from services.worker_service import get_worker_service
from users.models import Profile
from users.serializers import ProfileEditSerializer, UserProfileSerializer

from api.filters import (
    ScanReportAccessFilter,
    ScanReportFieldFilter,
    ScanReportValueFilter,
)
from api.mixins import ScanReportPermissionMixin
from api.paginations import CustomPagination
from api.serializers import (
    ColumnUsesSerializer,
    ConceptSerializerV2,
    GetRulesAnalysis,
    NlpSettingsSerializer,
    ScanReportConceptDetailSerializerV3,
    ScanReportConceptSerializer,
    ScanReportConceptSerializerV2,
    ScanReportCreateSerializer,
    ScanReportEditSerializer,
    ScanReportFieldEditSerializer,
    ScanReportFieldListSerializerV2,
    ScanReportFieldListSerializerV3,
    ScanReportFilesSerializer,
    ScanReportTableEditSerializer,
    ScanReportTableFieldMappingSerializer,
    ScanReportTableListSerializerV2,
    ScanReportValueEditSerializer,
    ScanReportValueViewSerializerV2,
    ScanReportValueViewSerializerV3,
    ScanReportViewSerializerV2,
    UserSerializer,
    VocabularySerializer,
    validation_error_detail,
)

logger = logging.getLogger(__name__)
storage_service = StorageService()
worker_service = get_worker_service()


class DataPartnerViewSet(GenericAPIView, ListModelMixin):
    """
    A viewset for handling DataPartner objects.

    This viewset provides a GET method to retrieve a list of all
    DataPartner objects using the ListModelMixin.

    Attributes:
        queryset (QuerySet): A queryset containing all DataPartner objects.
        serializer_class (Serializer): The serializer class used for
            serializing and deserializing DataPartner objects.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests to return a list of DataPartner objects.
    """

    queryset = DataPartner.objects.all().order_by("name")
    serializer_class = DataPartnerSerializer

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)


class ConceptFilterViewSetV2(GenericAPIView, ListModelMixin):
    """
    A viewset for filtering and listing Concept objects.

    This viewset provides functionality to filter and paginate Concept
    objects based on specified fields and their values. It uses
    DjangoFilterBackend for filtering and a custom pagination class for
    paginating the results.

    Attributes:
        queryset (QuerySet): The base queryset for retrieving Concept
            objects, ordered by `concept_id`.
        serializer_class (Serializer): The serializer class used for
            serializing Concept objects.
        filter_backends (list): A list of filter backends to apply to
            the queryset.
        pagination_class (Pagination): The pagination class used for
            paginating the results.
        filterset_fields (dict): A dictionary defining the fields that
            can be filtered and the types of filtering allowed for each
            field.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests to retrieve a filtered and paginated
            list of Concept objects.
    """

    queryset = Concept.objects.all().order_by("concept_id")
    serializer_class = ConceptSerializerV2
    filter_backends = [DjangoFilterBackend]
    pagination_class = CustomPagination
    filterset_fields = {
        "concept_id": ["in", "exact"],
        "concept_code": ["in", "exact"],
        "vocabulary_id": ["in", "exact"],
        "domain_id": ["in", "exact"],
    }

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)


class VocabularyListView(GenericAPIView, ListModelMixin):
    """
    A view for listing the OMOP Vocabulary reference table.

    Exposes the vocabularies loaded into the OMOP CDM, so users can see
    which vocabularies and versions are available before mapping or
    building a data dictionary.

    Attributes:
        queryset (QuerySet): The base queryset for retrieving Vocabulary
            objects, ordered by `vocabulary_id`.
        serializer_class (Serializer): The serializer class used for
            serializing Vocabulary objects.
        filter_backends (list): A list of filter backends to apply to
            the queryset.
        ordering_fields (list): Fields that can be used for ordering.
        filterset_fields (dict): A dictionary defining the fields that
            can be filtered and the types of filtering allowed for each
            field.
        pagination_class (Pagination): The pagination class used for
            paginating the results.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests to retrieve a filtered, ordered and
            paginated list of Vocabulary objects.
    """

    queryset = Vocabulary.objects.all().order_by("vocabulary_id")
    serializer_class = VocabularySerializer
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["vocabulary_id", "vocabulary_name", "vocabulary_version"]
    filterset_fields = {
        "vocabulary_id": ["in", "exact", "icontains"],
        "vocabulary_name": ["icontains"],
    }
    pagination_class = CustomPagination

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)


class UserViewSet(GenericAPIView, ListModelMixin):
    """
    A viewset for handling user-related API requests.

    This viewset provides a GET method to retrieve a list of users.

    Attributes:
        queryset (QuerySet): The queryset containing all User objects.
        serializer_class (Serializer): The serializer class used to
            serialize User objects.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests to return a list of users.
    """

    queryset = User.objects.all()
    serializer_class = UserSerializer

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)


class UserFilterViewSet(GenericAPIView, ListModelMixin):
    """
    A viewset for filtering and listing User objects.

    Supports filtering by `id` (exact, in) and `is_active` (exact).

    Methods:
        get(request, *args, **kwargs): Returns a filtered list of users.
    """

    queryset = User.objects.all()
    serializer_class = UserSerializer
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["id", "username"]
    filterset_fields = {"id": ["in", "exact"], "is_active": ["exact"]}

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)


class UserDetailView(APIView):
    """
    A view that handles retrieving the details of the authenticated user.

    This view requires the user to be authenticated and uses the
    `IsAuthenticated` permission class to enforce this. When a GET
    request is made to this view, it serializes the authenticated
    user's data using the `UserSerializer` and returns it in the
    response.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests. Serializes the authenticated user's
            data and returns it in the response.

    Attributes:
        permission_classes (list): A list of permission classes that
            restrict access to authenticated users only.
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(
        request=OpenApiTypes.OBJECT,
        responses={
            200: OpenApiTypes.OBJECT,
            401: OpenApiTypes.OBJECT,
        },
        description="Retrieve the details of the authenticated user.",
    )
    def get(self, request, *args, **kwargs):
        serializer = UserSerializer(request.user)
        return Response(serializer.data)


class UserProfileDetailView(GenericAPIView):
    """
    Retrieves a user's profile (username, Data Partner, ORCID iD) by ID.

    Also handles `PATCH` requests to edit a profile, restricted to the
    profile's own user.

    Methods:
        get(request, *args, **kwargs):
            Returns the target user's profile.
        patch(request, *args, **kwargs):
            Updates the requesting user's own `data_partner`/`orcid`.
            Raises `PermissionDenied` if the target user is not the
            requesting user.
    """

    queryset = User.objects.select_related("profile", "profile__data_partner")
    permission_classes = [IsAuthenticated]

    def get_serializer_class(self):
        if self.request.method == "PATCH":
            return ProfileEditSerializer
        return UserProfileSerializer

    def get(self, request, *args, **kwargs):
        user = self.get_object()
        Profile.objects.get_or_create(user=user)
        serializer = self.get_serializer(user)
        return Response(serializer.data)

    def patch(self, request, *args, **kwargs):
        user = self.get_object()
        if user.id != request.user.id:
            raise PermissionDenied("You may only edit your own profile.")
        profile, _ = Profile.objects.get_or_create(user=user)
        serializer = self.get_serializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(UserProfileSerializer(user).data)


class UserSharedProjectsView(GenericAPIView, ListModelMixin):
    """
    Lists the Projects that both the requesting user and the user
    identified by `pk` are members of.
    """

    serializer_class = ProjectNameSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        target_user = get_object_or_404(User, pk=self.kwargs["pk"])
        return Project.objects.filter(members=self.request.user).filter(
            members=target_user
        )

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)


class ScanReportIndexV2(GenericAPIView, ListModelMixin, CreateModelMixin):
    """
    A custom viewset for managing and listing scan reports with
    enhanced functionality for version 2.

    This viewset extends the base functionality to include:
    - Advanced filtering options for scan reports based on various fields.
    - Custom ordering capabilities to sort scan reports by specific
      attributes.
    - Integration with a custom pagination class for efficient data
      retrieval.

    Features:
    - Supports filtering by fields such as `hidden`, `dataset`,
      `upload_status`, and more.
    - Allows ordering by attributes like `id`, `name`, `created_at`, and
      `dataset`.
    - Provides a seamless interface for retrieving and creating scan
      reports.

    Methods:
    - `get`: Handles GET requests to retrieve a paginated and filtered
      list of scan reports.
    - `post`: Handles POST requests to create new scan reports with file
      uploads.
    """

    queryset = ScanReport.objects.all()
    parser_classes = [MultiPartParser, FormParser]
    filter_backends = [
        DjangoFilterBackend,
        OrderingFilter,
        ScanReportAccessFilter,
    ]
    filterset_fields = {
        "hidden": ["exact"],
        "dataset": ["in", "icontains"],
        "upload_status__value": ["in"],
        "mapping_status__value": ["in"],
        "parent_dataset": ["exact"],
    }
    ordering_fields = [
        "id",
        "name",
        "created_at",
        "dataset",
        "parent_dataset",
    ]
    pagination_class = CustomPagination
    ordering = "-created_at"

    @extend_schema(responses=ScanReportViewSerializerV2)
    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)

    def get_scan_report_file(self, request):
        return request.data.get("scan_report_file", None)

    def get_serializer_class(self):
        if self.request.method in ["GET"]:
            return ScanReportViewSerializerV2
        if self.request.method in ["POST"]:
            return ScanReportFilesSerializer
        if self.request.method in ["DELETE", "PATCH", "PUT"]:
            return ScanReportEditSerializer
        return super().get_serializer_class()

    def post(self, request, *args, **kwargs):
        non_file_serializer = ScanReportCreateSerializer(
            data=request.data, context={"request": request}
        )
        if not non_file_serializer.is_valid():
            return Response(
                non_file_serializer.errors, status=status.HTTP_400_BAD_REQUEST
            )

        file_serializer = self.get_serializer(data=request.FILES)
        if not file_serializer.is_valid():
            return Response(file_serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        self.perform_create(file_serializer, non_file_serializer)
        headers = self.get_success_headers(file_serializer.data)
        return Response(
            file_serializer.data, status=status.HTTP_201_CREATED, headers=headers
        )

    def perform_create(self, serializer, non_file_serializer):
        validatedFiles = serializer.validated_data
        validatedData = non_file_serializer.validated_data
        # List all the validated data and files
        valid_data_dictionary_file = validatedFiles.get("data_dictionary_file")
        valid_scan_report_file = validatedFiles.get("scan_report_file")
        valid_visibility = validatedData.get("visibility")
        valid_viewers = validatedData.get("viewers")
        valid_editors = validatedData.get("editors")
        valid_dataset = validatedData.get("dataset")
        valid_parent_dataset = validatedData.get("parent_dataset")

        rand = "".join(random.choices(string.ascii_lowercase + string.digits, k=8))
        dt = f"{datetime.datetime.now():%Y%m%d-%H%M%S}"

        # No file means the caller intends to build the Scan Report's tables,
        # fields, and values directly via the API, so there's nothing to
        # upload or hand off to the Airflow processing DAG - the report just
        # starts out empty and IN_PROGRESS.
        if valid_scan_report_file is None:
            scan_report = ScanReport.objects.create(
                dataset=valid_dataset,
                parent_dataset=valid_parent_dataset,
                name=f"{valid_dataset}_{dt}_{rand}",
                visibility=valid_visibility,
                upload_status=UploadStatus.objects.get(value="IN_PROGRESS"),
            )
            scan_report.author = self.request.user
            scan_report.save()

            if sr_viewers := valid_viewers:
                scan_report.viewers.add(*sr_viewers)
            if sr_editors := valid_editors:
                scan_report.editors.add(*sr_editors)

            record_activity(
                scope_type=ScopeType.SCAN_REPORT,
                scope_id=scan_report.id,
                verb=Verb.SCAN_REPORT_CREATED,
                actor=self.request.user,
                object_type="scanreport",
                object_id=scan_report.id,
                detail={"scan_report_name": scan_report.dataset},
            )
            return

        # Create an entry in ScanReport for the uploaded Scan Report
        scan_report = ScanReport.objects.create(
            dataset=valid_dataset,
            parent_dataset=valid_parent_dataset,
            name=storage_service.modify_filename(valid_scan_report_file, dt, rand),
            visibility=valid_visibility,
        )

        scan_report.author = self.request.user
        scan_report.save()

        # Add viewers to the scan report if specified
        if sr_viewers := valid_viewers:
            scan_report.viewers.add(*sr_viewers)

        # Add editors to the scan report if specified
        if sr_editors := valid_editors:
            scan_report.editors.add(*sr_editors)

        # Spreadsheet Content Type
        spreadsheet_content_type = (
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )

        # If there's no data dictionary supplied, only upload the scan report
        # Set data_dictionary_blob in Azure message to None
        if str(valid_data_dictionary_file) == "None":
            message_body = {
                "scan_report_id": scan_report.id,
                "scan_report_blob": scan_report.name,
                "data_dictionary_blob": "None",
            }

            storage_service.upload_file(
                scan_report.name,
                "scan-reports",
                valid_scan_report_file,
                spreadsheet_content_type,
                use_read_method=False,
            )

        else:
            # Persist the structured CSV rows before handing the file to Airflow.
            # Keep the original blob as well for downloads and legacy consumers.
            dictionary_content = valid_data_dictionary_file.read().decode("utf-8-sig")
            valid_data_dictionary_file.seek(0)

            with transaction.atomic():
                data_dictionary = DataDictionary.objects.create(
                    name=f"{os.path.splitext(str(valid_data_dictionary_file))[0]}"
                    f"_{dt}{rand}.csv"
                )
                store_data_dictionary_entries(data_dictionary, dictionary_content)
                scan_report.data_dictionary = data_dictionary
                scan_report.save()

            message_body = {
                "scan_report_id": scan_report.id,
                "scan_report_blob": scan_report.name,
                "data_dictionary_blob": data_dictionary.name,
            }

            storage_service.upload_file(
                scan_report.name,
                "scan-reports",
                valid_scan_report_file,
                spreadsheet_content_type,
                use_read_method=False,
            )
            storage_service.upload_file(
                data_dictionary.name,
                "data-dictionaries",
                valid_data_dictionary_file,
                "text/csv",
                use_read_method=False,
            )

        # send to the workers service
        worker_service.trigger_scan_report_processing(message_body)

        record_activity(
            scope_type=ScopeType.SCAN_REPORT,
            scope_id=scan_report.id,
            verb=Verb.SCAN_REPORT_UPLOADED,
            actor=self.request.user,
            object_type="scanreport",
            object_id=scan_report.id,
            detail={
                "scan_report_name": scan_report.dataset,
                "file_name": scan_report.name,
            },
        )


class ScanReportDetailV2(
    ScanReportPermissionMixin,
    GenericAPIView,
    RetrieveModelMixin,
    UpdateModelMixin,
    DestroyModelMixin,
):
    """
    A view for handling detailed operations on ScanReport objects.

    This class-based view provides functionality for retrieving,
    updating, and deleting ScanReport objects. It uses different
    serializers based on the HTTP method of the request.

    Inherits:
        - ScanReportPermissionMixin: Mixin to handle permissions for
          ScanReport objects.
        - GenericAPIView: Base class for generic API views.
        - RetrieveModelMixin: Mixin to add retrieve functionality.
        - UpdateModelMixin: Mixin to add update functionality.
        - DestroyModelMixin: Mixin to add delete functionality.

    Attributes:
        queryset (QuerySet): The queryset of ScanReport objects.
        serializer_class (Serializer): The default serializer class for
            the view.

    Methods:
        get_serializer_class():
            Returns the appropriate serializer class based on the HTTP
            method.

        get(request, *args, **kwargs):
            Handles GET requests to retrieve a ScanReport object.

        patch(request, *args, **kwargs):
            Handles PATCH requests to partially update a ScanReport
            object.

        delete(request, *args, **kwargs):
            Handles DELETE requests to delete a ScanReport object.

        perform_destroy(instance):
            Deletes the given ScanReport instance and its associated
            data from the storage service.
    """

    queryset = ScanReport.objects.all()
    serializer_class = ScanReportViewSerializerV2

    def get_serializer_class(self):
        if self.request.method in ["GET"]:
            return ScanReportViewSerializerV2
        if self.request.method in ["POST"]:
            return ScanReportFilesSerializer
        if self.request.method in ["DELETE", "PATCH", "PUT"]:
            return ScanReportEditSerializer
        return super().get_serializer_class()

    def get(self, request, *args, **kwargs):
        return self.retrieve(request, *args, **kwargs)

    def patch(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)

    def perform_update(self, serializer):
        """
        Diffs the human-editable fields before/after the update and, if
        anything actually changed, records one `scanreport.updated` entry
        describing the change. Fields that aren't edited through this form
        (upload_status, ...) are deliberately not tracked here.
        """
        instance: ScanReport = serializer.instance
        before_name = instance.dataset
        before_visibility = instance.visibility
        before_author = instance.author.username if instance.author else None
        before_mapping_status = (
            instance.mapping_status.value if instance.mapping_status else None
        )
        before_viewers = set(instance.viewers.values_list("username", flat=True))
        before_editors = set(instance.editors.values_list("username", flat=True))

        super().perform_update(serializer)

        detail = {}
        if instance.dataset != before_name:
            detail["name_from"] = before_name
            detail["name_to"] = instance.dataset
        if instance.visibility != before_visibility:
            detail["visibility_from"] = before_visibility
            detail["visibility_to"] = instance.visibility
        after_author = instance.author.username if instance.author else None
        if after_author != before_author:
            detail["author_from"] = before_author
            detail["author_to"] = after_author
        after_mapping_status = (
            instance.mapping_status.value if instance.mapping_status else None
        )
        if after_mapping_status != before_mapping_status:
            detail["mapping_status_from"] = before_mapping_status
            detail["mapping_status_to"] = after_mapping_status
        after_viewers = set(instance.viewers.values_list("username", flat=True))
        if added := sorted(after_viewers - before_viewers):
            detail["viewers_added"] = added
        if removed := sorted(before_viewers - after_viewers):
            detail["viewers_removed"] = removed
        after_editors = set(instance.editors.values_list("username", flat=True))
        if added := sorted(after_editors - before_editors):
            detail["editors_added"] = added
        if removed := sorted(before_editors - after_editors):
            detail["editors_removed"] = removed

        if detail:
            record_activity(
                scope_type=ScopeType.SCAN_REPORT,
                scope_id=instance.id,
                verb=Verb.SCAN_REPORT_UPDATED,
                actor=self.request.user,
                object_type="scanreport",
                object_id=instance.id,
                detail=detail,
            )

    def delete(self, request, *args, **kwargs):
        return self.destroy(request, *args, **kwargs)

    def perform_destroy(self, instance):
        # Delete the DB rows first, in one transaction, and only then the files.
        blobs = [(instance.name, "scan-reports")]
        if instance.data_dictionary:
            blobs.append((instance.data_dictionary.name, "data-dictionaries"))

        with transaction.atomic():
            _bulk_delete_scan_report_contents(instance)
            instance.delete()

        for blob_name, container in blobs:
            try:
                storage_service.delete_file(blob_name, container)
            except Exception:
                # The Scan Report is already gone; an orphaned file is
                # harmless, so log it for clean-up rather than returning a 500.
                logger.exception(
                    f"Scan Report {instance.pk} deleted but its file "
                    f"'{blob_name}' in '{container}' could not be removed."
                )


def _bulk_delete_scan_report_contents(scan_report: ScanReport) -> None:
    """
    Deletes a Scan Report's values, and the concepts and recommendations
    attached to its values and fields, with set-based queries.

    `ScanReportValue` and `ScanReportField` have `GenericRelation`s, which
    stop Django's delete collector from bulk deleting them: a plain
    `scan_report.delete()` loads every value row into Python first, which can
    take minutes for a large report. Clearing the generic relations up front
    and raw-deleting the values (nothing else references them, and no
    delete signals are registered for them) leaves only the small tables for
    the collector.
    """
    fields = ScanReportField.objects.filter(scan_report_table__scan_report=scan_report)
    values = ScanReportValue.objects.filter(scan_report_field__in=fields)

    for model, queryset in ((ScanReportValue, values), (ScanReportField, fields)):
        content_type = ContentType.objects.get_for_model(model)
        ids = queryset.values("id")
        # Cascades to the MappingRules built from these concepts.
        ScanReportConcept.objects.filter(
            content_type=content_type, object_id__in=ids
        ).delete()
        MappingRecommendation.objects.filter(
            content_type=content_type, object_id__in=ids
        ).delete()

    values._raw_delete(values.db)


class ScanReportTableIndexV2(ScanReportPermissionMixin, GenericAPIView, ListModelMixin):
    """
    ScanReportTableIndexV2 is a view that provides a paginated list of
    Scan Report Tables associated with a specific Scan Report. It
    supports filtering, ordering, and pagination.

    Features:
    - **Filtering**: Allows filtering by the `name` field using
      case-insensitive containment (`icontains`).
    - **Ordering**: Supports ordering by `name`, `person_id`, and
      `date_event`. Default ordering is by `-created_at`.
    - **Pagination**: Utilizes a custom pagination class
      (`CustomPagination`) for paginated responses.

    Attributes:
    - `filterset_fields`: Defines the fields available for filtering.
    - `filter_backends`: Specifies the backends used for filtering and
      ordering.
    - `ordering_fields`: Lists the fields available for ordering.
    - `pagination_class`: Specifies the pagination class to be used.
    - `ordering`: Defines the default ordering for the queryset.
    - `serializer_class`: Specifies the serializer used for serializing
      the response data.

    Methods:
    - `get`: Handles GET requests and returns a paginated list of Scan
      Report Tables.
    - `get_queryset`: Returns the queryset of Scan Report Tables
      filtered by the associated Scan Report.
    """

    filterset_fields = {
        "name": ["icontains"],
    }
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["name", "person_id", "date_event"]
    pagination_class = CustomPagination
    ordering = "-created_at"
    serializer_class = ScanReportTableListSerializerV2

    @extend_schema(responses=ScanReportTableListSerializerV2)
    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)

    def get_queryset(self):
        return ScanReportTable.objects.filter(scan_report=self.scan_report)

    @extend_schema(
        request=ScanReportTableEditSerializer(many=True),
        responses=ScanReportTableListSerializerV2(many=True),
    )
    def post(self, request, *args, **kwargs):
        if not isinstance(request.data, list):
            raise ParseError("Expected a JSON array of tables.")
        data = [{**item, "scan_report": self.scan_report.pk} for item in request.data]
        serializer = ScanReportTableEditSerializer(data=data, many=True)
        serializer.is_valid(raise_exception=True)
        tables_data = [
            {k: v for k, v in item.items() if k != "scan_report"}
            for item in serializer.validated_data
        ]
        tables = bulk_create_tables(self.scan_report, tables_data)

        record_activity(
            scope_type=ScopeType.SCAN_REPORT,
            scope_id=self.scan_report.id,
            verb=Verb.SCAN_REPORT_TABLES_ADDED,
            actor=request.user,
            object_type="scanreport",
            object_id=self.scan_report.id,
            detail={"count": len(tables)},
        )
        output_serializer = ScanReportTableListSerializerV2(tables, many=True)
        return Response(output_serializer.data, status=status.HTTP_201_CREATED)


AUTO_MAPPING_RUNNING = (
    "Auto-mapping is running for this table. Please wait until it completes before "
    "changing which columns' values are mapped to concepts."
)


def _bad_request(detail: str, **extra) -> Response:
    return Response({"detail": detail, **extra}, status=status.HTTP_400_BAD_REQUEST)


class ScanReportTableFieldMappingsV2(ScanReportPermissionMixin, GenericAPIView):
    """
    Table-level field mappings of a note or note_nlp Scan Report Table: the
    OMOP fields filled from a source column or a constant rather than from
    concepts (e.g. note_text, lexical_variant, nlp_system).

    - GET: {"fields": the OMOP fields the table's role can map, "mappings":
      the table's field mappings, "columns": the table's columns and whether
      each takes concepts, "export_problems": why the table would be left out of
      the exported rules (empty if it isn't)}.
    - PUT: replace all the mappings. Body: a list of
      {"omop_field": <name>, "source_field": <field id>},
      {"omop_field": <name>, "constant_value": <value>}, or, for a concept field,
      {"omop_field": <name>, "source_field": <field id>, "map_values": true} to
      take the concepts mapped to that column's values, or, for
      note_nlp_concept_id, {"omop_field": <name>, "source_field": <field id>,
      "vocabulary_id": <vocabulary>} for Carrot Transform to look up its codes.
      Every required field for the table's role must be included.
    - PATCH: set or clear fixed values, leaving every other mapping as it is.
      Body: a list of {"omop_field": <name>, "constant_value": <value> or null}.

    To change what one column is used for, see ScanReportColumnUsesV2.
    """

    serializer_class = ScanReportTableFieldMappingSerializer

    def get_table(self) -> ScanReportTable:
        return get_object_or_404(
            ScanReportTable, pk=self.kwargs["table_pk"], scan_report=self.scan_report
        )

    def _response(self, table: ScanReportTable) -> Response:
        mappings = table.field_mappings.select_related(
            "omop_field", "source_field"
        ).order_by("omop_field__field")
        fields = [
            {
                "omop_field": name,
                "required": spec.required,
                "source": spec.source,
                "constant": spec.constant,
                "concept": spec.concept,
                "values": spec.values,
                "vocabulary": spec.vocabulary,
                "multiple": spec.multiple,
                "date": spec.date,
            }
            for name, spec in allowed_fields(table.table_role).items()
        ]
        return Response(
            {
                "fields": fields,
                "mappings": self.get_serializer(mappings, many=True).data,
                "columns": describe_columns(table) if fields else [],
                "export_problems": export_problems(table),
            }
        )

    def get(self, request, *args, **kwargs):
        return self._response(self.get_table())

    def _validate(self, table: ScanReportTable, data):
        """The validated mappings, or the error response"""
        if not allowed_fields(table.table_role):
            return None, _bad_request(
                f"Tables with role '{table.table_role}' have no field mappings."
            )
        serializer = self.get_serializer(
            data=data,
            many=True,
            context={**self.get_serializer_context(), "table": table},
        )
        if not serializer.is_valid():
            return None, _bad_request(
                validation_error_detail(serializer.errors), errors=serializer.errors
            )
        specs = allowed_fields(table.table_role)
        names = [
            item["omop_field"].field
            for item in serializer.validated_data
            if not specs[item["omop_field"].field].multiple
        ]
        duplicated = sorted({name for name in names if names.count(name) > 1})
        if duplicated:
            return None, _bad_request(
                f"Fields mapped more than once: {', '.join(duplicated)}.",
                duplicated=duplicated,
            )
        return serializer.validated_data, None

    def put(self, request, *args, **kwargs):
        table = self.get_table()
        items, error = self._validate(table, request.data)
        if error:
            return error

        value_fields = [item["source_field"] for item in items if item["map_values"]]
        reused = sorted(
            {field.name for field in value_fields if value_fields.count(field) > 1}
        )
        if reused:
            return _bad_request(
                "A column's values can only be mapped to concepts for one field: "
                f"{', '.join(reused)} is used for more than one."
            )
        names = {item["omop_field"].field for item in items}
        missing = sorted(
            name
            for name, spec in allowed_fields(table.table_role).items()
            if spec.required and name not in names
        )
        if missing:
            return _bad_request(
                f"Required fields missing: {', '.join(missing)}.",
                missing_required=missing,
            )

        def replace():
            table.field_mappings.all().delete()
            ScanReportTableFieldMapping.objects.bulk_create(
                ScanReportTableFieldMapping(scan_report_table=table, **item)
                for item in items
            )
            # A column fills a field from its values or makes records, not both
            ScanReportField.objects.filter(
                id__in=[field.id for field in value_fields]
            ).update(map_to_concepts=False)

        try:
            change_uses(table, replace)
        except AutoMappingRunning:
            return _bad_request(AUTO_MAPPING_RUNNING)
        return self._response(table)

    def patch(self, request, *args, **kwargs):
        table = self.get_table()
        if not isinstance(request.data, list) or not all(
            isinstance(item, dict) and set(item) == {"omop_field", "constant_value"}
            for item in request.data
        ):
            return _bad_request(
                "Expected a list of {omop_field, constant_value}: only fixed values "
                "can be changed here."
            )
        cleared = [
            item["omop_field"]
            for item in request.data
            if item["constant_value"] is None
        ]
        items, error = self._validate(
            table,
            [item for item in request.data if item["constant_value"] is not None],
        )
        if error:
            return error
        from_columns = table.field_mappings.filter(
            omop_field__in=[item["omop_field"] for item in items],
            source_field__isnull=False,
        ).select_related("omop_field", "source_field")
        if from_columns:
            return _bad_request(
                " ".join(
                    f"{mapping.omop_field.field} is filled from the column "
                    f"'{mapping.source_field.name}'. Change what that column is used "
                    "for first."
                    for mapping in from_columns
                )
            )
        with transaction.atomic():
            # Fixed values don't change which columns take concepts
            table.field_mappings.filter(
                Q(omop_field__field__in=cleared)
                | Q(omop_field__in=[item["omop_field"] for item in items]),
                source_field__isnull=True,
            ).delete()
            ScanReportTableFieldMapping.objects.bulk_create(
                ScanReportTableFieldMapping(scan_report_table=table, **item)
                for item in items
            )
        return self._response(table)


class ScanReportColumnUsesV2(ScanReportTableFieldMappingsV2):
    """
    What one column of a note or note_nlp Scan Report Table is used for.

    - PUT: replace the column's uses. Body: {"uses": [{"omop_field": <name>,
      "map_values": <bool>, "vocabulary_id": <vocabulary>}], "map_to_concepts":
      <bool>}; an empty list means the column isn't used. An OMOP field has one
      source, so a use takes the field from the column or fixed value that had
      it. Returns the same as the table's field mappings.

    Required fields can still be missing: the response's export_problems says
    what's left to choose.
    """

    serializer_class = ScanReportTableFieldMappingSerializer
    http_method_names = ["put", "options"]

    def put(self, request, *args, **kwargs):
        table = self.get_table()
        column = get_object_or_404(
            ScanReportField, pk=self.kwargs["field_pk"], scan_report_table=table
        )
        if not has_column_uses(table):
            return _bad_request(
                f"The columns of a table with role '{table.table_role}' have no uses "
                "to choose."
            )
        serializer = ColumnUsesSerializer(
            data=request.data,
            context={
                **self.get_serializer_context(),
                "table": table,
                "source_field": column,
            },
        )
        if not serializer.is_valid():
            # The uses' messages name the column and field they're about, so
            # they're given without a "uses:" label
            errors = dict(serializer.errors)
            uses_errors = errors.pop("uses", None)
            return _bad_request(
                " ".join(
                    validation_error_detail(part)
                    for part in (uses_errors, errors)
                    if part
                )
            )
        uses = serializer.validated_data["uses"]

        specs = allowed_fields(table.table_role)
        # A field has one source, unless several columns can fill it together
        taken = [
            use["omop_field"]
            for use in uses
            if not specs[use["omop_field"].field].multiple
        ]

        def replace():
            table.field_mappings.filter(
                Q(source_field=column) | Q(omop_field__in=taken)
            ).delete()
            ScanReportTableFieldMapping.objects.bulk_create(
                ScanReportTableFieldMapping(scan_report_table=table, **use)
                for use in uses
            )
            column.map_to_concepts = serializer.validated_data["map_to_concepts"]
            column.save(update_fields=["map_to_concepts", "updated_at"])

        try:
            change_uses(table, replace)
        except AutoMappingRunning:
            return _bad_request(AUTO_MAPPING_RUNNING)
        return self._response(table)


class ScanReportNoteTablesV2(ScanReportPermissionMixin, GenericAPIView):
    """
    The note and note_nlp tables of a Scan Report, for the rules page: their
    records are built from table-level field mappings rather than from mapping
    rules, so they're listed separately.

    - GET: [{"id", "name", "table_role", "type_concept_id", "mappings" (as the
      field-mappings endpoint gives them), "export_problems"}], in table order.
    """

    serializer_class = ScanReportTableFieldMappingSerializer
    http_method_names = ["get"]

    def get(self, request, *args, **kwargs):
        tables = ScanReportTable.objects.filter(
            scan_report=self.scan_report,
            table_role__in=[TableRole.NOTE, TableRole.NOTE_NLP],
        ).order_by("id")
        return Response(
            [
                {
                    "id": table.id,
                    "name": table.name,
                    "table_role": table.table_role,
                    "type_concept_id": table.type_concept_id,
                    "mappings": self.get_serializer(
                        table.field_mappings.select_related(
                            "omop_field", "source_field"
                        ).order_by("omop_field__field"),
                        many=True,
                    ).data,
                    "export_problems": export_problems(table),
                }
                for table in tables
            ]
        )


class ScanReportTableNlpSettingsV2(ScanReportPermissionMixin, GenericAPIView):
    """
    Derived-record settings of a note_nlp Scan Report Table. Domain records
    derived from the table's rows (e.g. conditions) are only written for rows
    that give a note_nlp record and match no exclusion, and are linked to their
    note_nlp record in fact_relationship when the link concepts are set.

    - GET: {"source_domain_concept", "relationship_concept",
      "reverse_relationship_concept" (each {"concept_id", "concept_name"} or
      null), "exclusions": [{"source_field", "source_field_name",
      "excluded_values"}], "all_terms_apply": whether someone has checked that
      no terms need excluding}.
    - PUT: change them. Body: the concepts as concept ids (all three, or all
      null), "exclusions": [{"source_field": <field id>,
      "excluded_values": [...]}], and "all_terms_apply": <bool>. Anything left
      out stays as it is. The table is only exported once it has exclusions or
      all_terms_apply is true.

    Saving doesn't re-run auto-mapping: these settings only affect the rules
    export.
    """

    serializer_class = NlpSettingsSerializer

    def get_table(self) -> ScanReportTable:
        return get_object_or_404(
            ScanReportTable, pk=self.kwargs["table_pk"], scan_report=self.scan_report
        )

    def get(self, request, *args, **kwargs):
        return Response(NlpSettingsSerializer.represent(self.get_table()))

    def put(self, request, *args, **kwargs):
        table = self.get_table()
        if table.table_role != TableRole.NOTE_NLP:
            return Response(
                {"detail": "Only note_nlp tables have NLP settings."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = self.get_serializer(
            data=request.data,
            context={**self.get_serializer_context(), "table": table},
        )
        if not serializer.is_valid():
            return Response(
                {
                    "detail": validation_error_detail(serializer.errors),
                    "errors": serializer.errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            serializer.save_to(table)
        return Response(NlpSettingsSerializer.represent(table))


class ScanReportTableDetailV2(
    ScanReportPermissionMixin, GenericAPIView, RetrieveModelMixin, UpdateModelMixin
):
    """
    A view for handling detailed operations on ScanReportTable objects.

    This view provides functionality for retrieving and updating
    ScanReportTable instances. It uses different serializers for GET and
    modification requests (PUT, PATCH, DELETE). Additionally, it triggers
    background jobs for mapping rules when a partial update (PATCH) is
    performed.

    Attributes:
        queryset (QuerySet): The queryset of ScanReportTable objects.
        serializer_class (Serializer): The default serializer class for
            the view.

    Methods:
        get_object():
            Retrieves a ScanReportTable instance based on the provided
            table_pk.

        get(request, *args, **kwargs):
            Handles GET requests to retrieve a ScanReportTable instance.

        get_serializer_class():
            Determines the serializer class to use based on the request
            method.

        patch(request, *args, **kwargs):
            Handles PATCH requests to partially update a ScanReportTable
            instance. Deletes existing mapping rules, triggers
            background jobs for mapping, and ensures no duplicate jobs
            are running for the same table.
    """

    queryset = ScanReportTable.objects.all()
    serializer_class = ScanReportTableListSerializerV2

    def get_object(self):
        return get_object_or_404(self.queryset, pk=self.kwargs["table_pk"])

    def get(self, request, *args, **kwargs):
        return self.retrieve(request, *args, **kwargs)

    def get_serializer_class(self):
        if self.request.method in ["GET", "POST"]:
            # use the view serialiser if on GET requests
            return ScanReportTableListSerializerV2
        if self.request.method in ["PUT", "PATCH", "DELETE"]:
            # use the edit serialiser when the user tries to alter the scan report
            return ScanReportTableEditSerializer
        return super().get_serializer_class()

    def patch(self, request: Any, *args: Any, **kwargs: Any) -> Response:
        """
        Perform a partial update on the instance and trigger background
        processing jobs.

        This method handles the partial update of a database instance,
        deletes existing mapping rules, and triggers a series of
        background jobs to process the updated data. It ensures that no
        duplicate jobs are created for the same table while a job is
        already in progress.

        Args:
            request (Any): The HTTP request object containing the data for
                the update.
            **kwargs (Any): Additional keyword arguments. The "partial" key
                is used to determine if the update is partial (default is
                True).

        Returns:
            Response: A DRF Response object containing the serialized data
                of the updated instance or an error message if a job is
                already in progress.

        Raises:
            requests.exceptions.HTTPError: If the HTTP request to the worker
                service fails.

        Workflow:
            1. Retrieve the instance to be updated.
            2. Validate and apply the partial update using the serializer.
            3. Delete existing mapping rules for the instance.
            4. Prepare and send a message to the worker service to trigger
               background jobs.
            5. Create job records for the processing stages:
               - BUILD_CONCEPTS_FROM_DICT (initial stage, marked as
                 IN_PROGRESS)
               - REUSE_CONCEPTS
               - GENERATE_RULES
            6. Handle any HTTP errors during the worker service request.

        Notes:
            - The worker service URL and credentials are configured in the
              application settings.
            - If a job is already in progress for the table, the method
              returns a 400 BAD REQUEST response with an appropriate error
              message.
            - The worker ID returned by the worker service is not currently
              saved but can be utilized for tracking job status in the
              future.
        """
        instance: ScanReportTable = self.get_object()
        partial = kwargs.pop("partial", True)
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        if not serializer.is_valid():
            # `detail` is the one message the client shows
            return Response(
                {
                    **serializer.errors,
                    "detail": validation_error_detail(serializer.errors),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Auto-mapping needs both, so they can't be left or made empty
        missing = [
            name
            for name in ("person_id", "date_event")
            if serializer.validated_data.get(name, getattr(instance, name)) is None
        ]
        if missing:
            return Response(
                {
                    **{name: ["This field is required."] for name in missing},
                    "detail": "Some required fields are incomplete.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Prevent double-updating from backend. Checked before saving, so a refused
        # update changes nothing.
        if Job.objects.filter(
            scan_report_table=instance,
            status=StageStatus.objects.get(value="IN_PROGRESS"),
        ):
            return Response(
                {
                    "detail": "There is a job running for this table. Please wait until it complete before updating."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        self.perform_update(serializer)

        # Map the table
        scan_report_instance: ScanReport = instance.scan_report
        data_dictionary_name: Optional[str] = (
            scan_report_instance.data_dictionary.name
            if scan_report_instance.data_dictionary
            else None
        )

        # Trigger auto mapping
        worker_service.trigger_auto_mapping(
            scan_report=scan_report_instance,
            table=instance,
            data_dictionary_name=data_dictionary_name,
            trigger_reuse_concepts=instance.trigger_reuse,
        )

        record_activity(
            scope_type=ScopeType.SCAN_REPORT,
            scope_id=scan_report_instance.id,
            verb=Verb.AUTOMAP_RAN,
            actor=request.user,
            object_type="scanreporttable",
            object_id=instance.id,
            detail={
                "table_id": instance.id,
                "table_name": instance.name,
                "trigger_reuse_concepts": instance.trigger_reuse,
            },
        )

        # Create Job records if no errors
        # For the first stage, default status is IN_PROGRESS
        Job.objects.create(
            scan_report=scan_report_instance,
            scan_report_table=instance,
            stage=JobStage.objects.get(value="BUILD_CONCEPTS_FROM_DICT"),
            status=StageStatus.objects.get(value="IN_PROGRESS"),
        )
        for stage in [
            "REUSE_CONCEPTS",
            "GENERATE_RULES",
        ]:
            Job.objects.create(
                scan_report=scan_report_instance,
                scan_report_table=instance,
                stage=JobStage.objects.get(value=stage),
            )
        # TODO: The worker_id can be used for status, but we need to save it somewhere.
        # resp_json = response.json()
        # worker_id = resp_json.get("instanceId")

        return Response(serializer.data)


class ScanReportFieldIndexV2(ScanReportPermissionMixin, GenericAPIView, ListModelMixin):
    """
    A view that provides a list of ScanReportField objects associated
    with a specific ScanReportTable. This view supports filtering,
    ordering, and pagination for the ScanReportField objects. It also
    caches the response for 15 minutes and varies the cache based on
    cookies.

    Attributes:
        serializer_class (Serializer): The serializer class used for
            serializing the ScanReportField objects.
        filterset_fields (dict): Fields that can be filtered, with
            their respective lookup expressions.
        filter_backends (list): List of filter backends used for
            filtering and ordering.
        ordering_fields (list): Fields that can be used for ordering
            the results.
        pagination_class (Pagination): The pagination class used for
            paginating the results.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests and retrieves the ScanReportTable
            object based on the provided table_pk. Returns a list of
            ScanReportField objects associated with the table.
        get_queryset():
            Returns the queryset of ScanReportField objects filtered by
            the associated ScanReportTable.
        list(request, *args, **kwargs):
            Overrides the default list method to add caching and
            cookie-based variation. Returns the paginated and
            serialized list of ScanReportField objects.
    """

    serializer_class = ScanReportFieldListSerializerV2
    filterset_fields = {
        "name": ["icontains"],
    }
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["name", "description_column", "type_column"]
    pagination_class = CustomPagination

    @extend_schema(responses=ScanReportFieldListSerializerV2)
    def get(self, request, *args, **kwargs):
        self.table = get_object_or_404(ScanReportTable, pk=kwargs["table_pk"])

        return self.list(request, *args, **kwargs)

    def get_queryset(self):
        return ScanReportField.objects.filter(scan_report_table=self.table).order_by(
            "id"
        )

    @method_decorator(cache_page(60 * 15))
    @method_decorator(vary_on_cookie)
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        request=ScanReportFieldEditSerializer(many=True),
        responses=ScanReportFieldListSerializerV2(many=True),
    )
    def post(self, request, *args, **kwargs):
        self.table = get_object_or_404(ScanReportTable, pk=kwargs["table_pk"])
        if not isinstance(request.data, list):
            raise ParseError("Expected a JSON array of fields.")
        data = [{**item, "scan_report_table": self.table.pk} for item in request.data]
        serializer = ScanReportFieldEditSerializer(data=data, many=True)
        serializer.is_valid(raise_exception=True)
        fields_data = [
            {k: v for k, v in item.items() if k != "scan_report_table"}
            for item in serializer.validated_data
        ]
        fields = bulk_create_fields(self.table, fields_data)

        record_activity(
            scope_type=ScopeType.SCAN_REPORT,
            scope_id=self.table.scan_report_id,
            verb=Verb.SCAN_REPORT_FIELDS_ADDED,
            actor=request.user,
            object_type="scanreporttable",
            object_id=self.table.id,
            detail={
                "table_id": self.table.id,
                "table_name": self.table.name,
                "count": len(fields),
            },
        )
        output_serializer = ScanReportFieldListSerializerV2(fields, many=True)
        return Response(output_serializer.data, status=status.HTTP_201_CREATED)


class ScanReportFieldDetailV2(
    ScanReportPermissionMixin, GenericAPIView, RetrieveModelMixin, UpdateModelMixin
):
    """
    A view for handling detailed operations on ScanReportField objects.

    This view supports retrieving and partially updating a
    ScanReportField object. It uses different serializers for different
    HTTP methods and ensures proper permissions are applied through the
    ScanReportPermissionMixin.

    Inherits:
        - ScanReportPermissionMixin: Ensures the user has the required
          permissions.
        - GenericAPIView: Provides base functionality for API views.
        - RetrieveModelMixin: Adds support for retrieving a single
          model instance.
        - UpdateModelMixin: Adds support for updating a model instance.

    Attributes:
        model (Model): The model class associated with this view
            (ScanReportField).
        serializer_class (Serializer): The default serializer class for
            the view.

    Methods:
        get_object():
            Retrieves the ScanReportField object based on the
            `field_pk` URL parameter. Returns a 404 response if the
            object is not found.

        get(request, *args, **kwargs):
            Handles GET requests to retrieve a ScanReportField object.

        patch(request, *args, **kwargs):
            Handles PATCH requests to partially update a
            ScanReportField object.

        get_serializer_class():
            Determines the serializer class to use based on the HTTP
            method.
            - GET, POST: Uses ScanReportFieldListSerializerV2.
            - PUT, PATCH: Uses ScanReportFieldEditSerializer.
            Falls back to the default implementation for other methods.
    """

    model = ScanReportField
    serializer_class = ScanReportFieldListSerializerV2

    def get_object(self):
        return get_object_or_404(self.model, pk=self.kwargs["field_pk"])

    def get(self, request, *args, **kwargs):
        return self.retrieve(request, *args, **kwargs)

    def patch(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)

    def get_serializer_class(self):
        if self.request.method in ["GET", "POST"]:
            return ScanReportFieldListSerializerV2
        if self.request.method in ["PUT", "PATCH"]:
            return ScanReportFieldEditSerializer
        return super().get_serializer_class()


class ScanReportFieldIndexV3(ScanReportPermissionMixin, GenericAPIView, ListModelMixin):
    """
    A view that provides a list of ScanReportField objects associated
    with a specific ScanReportTable. Each field is returned with its
    nested ``concepts`` and ``mapping_recommendations`` so the client
    can render concept tags without follow-up requests. This view
    supports filtering (including ``has_concepts`` and
    ``creation_type``), ordering, and pagination.

    Attributes:
        serializer_class (Serializer): The serializer class used for
            serializing the ScanReportField objects (V3 — includes
            nested concepts and mapping recommendations).
        filterset_class (FilterSet): The filterset used for filtering,
            including the ``has_concepts`` and ``creation_type``
            filters.
        filter_backends (list): List of filter backends used for
            filtering and ordering.
        ordering_fields (list): Fields that can be used for ordering
            the results.
        pagination_class (Pagination): The pagination class used for
            paginating the results.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests and retrieves the ScanReportTable
            object based on the provided table_pk. Returns a list of
            ScanReportField objects associated with the table.
        get_queryset():
            Returns the queryset of ScanReportField objects filtered by
            the associated ScanReportTable, with ``select_related`` and
            ``prefetch_related`` applied to avoid N+1 queries when
            serializing nested concepts and mapping recommendations.
        list(request, *args, **kwargs):
            Returns the paginated and serialized list of
            ScanReportField objects. Caching is intentionally omitted
            (unlike V2) so concept edits are reflected immediately.
    """

    filterset_class = ScanReportFieldFilter
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["name", "description_column", "type_column"]
    pagination_class = CustomPagination
    serializer_class = ScanReportFieldListSerializerV3

    @extend_schema(responses=ScanReportFieldListSerializerV3)
    def get(self, request, *args, **kwargs):
        self.table = get_object_or_404(ScanReportTable, pk=kwargs["table_pk"])
        return self.list(request, *args, **kwargs)

    def get_queryset(self):
        return (
            ScanReportField.objects.filter(scan_report_table=self.table)
            .order_by("id")
            .select_related("scan_report_table")
            .prefetch_related(
                "concepts",
                "concepts__concept",
                "mapping_recommendations",
                "mapping_recommendations__concept",
            )
        )


class ScanReportValueListV2(ScanReportPermissionMixin, GenericAPIView, ListModelMixin):
    """
    A view for listing ScanReportValue objects associated with a
    specific ScanReportField. This view provides filtering,
    pagination, and caching capabilities for the ScanReportValue
    objects. It uses DjangoFilterBackend for filtering and a custom
    pagination class for paginated responses. The view also caches the
    list response for 15 minutes.

    Attributes:
        filterset_fields (dict): Specifies the fields and lookup types
            available for filtering.
        filter_backends (list): Specifies the filter backends to be
            used.
        pagination_class (class): Specifies the pagination class to be
            used.
        serializer_class (class): Specifies the serializer class to be
            used for the response.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests and retrieves the ScanReportField
            object based on the provided field_pk. Returns the list of
            ScanReportValue objects associated with the field.

        get_queryset():
            Returns the queryset of ScanReportValue objects filtered by
            the associated ScanReportField. The queryset is ordered by
            ID and only includes specific fields.

        list(request, *args, **kwargs):
            Overrides the default list method to add caching and
            vary-on-cookie functionality. Returns the paginated list of
            ScanReportValue objects.
    """

    filterset_fields = {
        "value": ["in", "icontains"],
    }
    filter_backends = [DjangoFilterBackend]
    pagination_class = CustomPagination
    serializer_class = ScanReportValueViewSerializerV2

    @extend_schema(responses=ScanReportValueViewSerializerV2)
    def get(self, request, *args, **kwargs):
        self.field = get_object_or_404(ScanReportField, pk=kwargs["field_pk"])

        return self.list(request, *args, **kwargs)

    def get_queryset(self):
        return ScanReportValue.objects.filter(scan_report_field=self.field).order_by(
            "id"
        )

    @method_decorator(cache_page(60 * 15))
    @method_decorator(vary_on_cookie)
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(
        request=ScanReportValueEditSerializer(many=True),
        responses=ScanReportValueViewSerializerV2(many=True),
    )
    def post(self, request, *args, **kwargs):
        self.field = get_object_or_404(ScanReportField, pk=kwargs["field_pk"])
        if not isinstance(request.data, list):
            raise ParseError("Expected a JSON array of values.")
        data = [{**item, "scan_report_field": self.field.pk} for item in request.data]
        serializer = ScanReportValueEditSerializer(data=data, many=True)
        serializer.is_valid(raise_exception=True)
        values_data = [
            {k: v for k, v in item.items() if k != "scan_report_field"}
            for item in serializer.validated_data
        ]
        values = bulk_create_values(self.field, values_data)

        record_activity(
            scope_type=ScopeType.SCAN_REPORT,
            scope_id=self.field.scan_report_table.scan_report_id,
            verb=Verb.SCAN_REPORT_VALUES_ADDED,
            actor=request.user,
            object_type="scanreportfield",
            object_id=self.field.id,
            detail={
                "field_id": self.field.id,
                "field_name": self.field.name,
                "count": len(values),
            },
        )
        output_serializer = ScanReportValueViewSerializerV2(values, many=True)
        return Response(output_serializer.data, status=status.HTTP_201_CREATED)


class ScanReportValueListV3(ScanReportPermissionMixin, GenericAPIView, ListModelMixin):
    """
    A view for listing ScanReportValue objects associated with a
    specific ScanReportField. This view provides filtering,
    pagination, and caching capabilities for the ScanReportValue
    objects. It uses DjangoFilterBackend for filtering and a custom
    pagination class for paginated responses. The view also caches the
    list response for 15 minutes.

    Attributes:
        filterset_fields (dict): Specifies the fields and lookup types
            available for filtering.
        filter_backends (list): Specifies the filter backends to be
            used.
        pagination_class (class): Specifies the pagination class to be
            used.
        serializer_class (class): Specifies the serializer class to be
            used for the response.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests and retrieves the ScanReportField
            object based on the provided field_pk. Returns the list of
            ScanReportValue objects associated with the field.

        get_queryset():
            Returns the queryset of ScanReportValue objects filtered by
            the associated ScanReportField. The queryset is ordered by
            ID and only includes specific fields.

        list(request, *args, **kwargs):
            Overrides the default list method to add caching and
            vary-on-cookie functionality. Returns the paginated list of
            ScanReportValue objects.
    """

    filterset_class = ScanReportValueFilter
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["value", "frequency", "value_description"]
    pagination_class = CustomPagination
    serializer_class = ScanReportValueViewSerializerV3

    @extend_schema(responses=ScanReportValueViewSerializerV3)
    def get(self, request, *args, **kwargs):
        self.field = get_object_or_404(ScanReportField, pk=kwargs["field_pk"])

        return self.list(request, *args, **kwargs)

    def get_queryset(self):
        return (
            ScanReportValue.objects.filter(scan_report_field=self.field)
            .order_by("id")
            .select_related("scan_report_field")
            .prefetch_related(
                "concepts",
                "concepts__concept",
                "mapping_recommendations",
                "mapping_recommendations__concept",
            )
        )

    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)


class ScanReportConceptDetailV3(
    ScanReportPermissionMixin, GenericAPIView, RetrieveModelMixin, UpdateModelMixin
):
    """
    A view for retrieving a specific ScanReportConcept object.
    """

    serializer_class = ScanReportConceptDetailSerializerV3

    def get_object(self):
        return get_object_or_404(ScanReportConcept, pk=self.kwargs["concept_pk"])

    def get(self, request, *args, **kwargs):
        return self.retrieve(request, *args, **kwargs)

    def patch(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)


class ScanReportConceptListV2(
    GenericAPIView, ListModelMixin, CreateModelMixin, DestroyModelMixin
):
    """
    API view for managing ScanReportConcept objects (Version V2).

    This view provides functionality to list, create, and delete
    ScanReportConcept objects. It includes validation logic for
    ensuring data integrity and consistency when creating new
    ScanReportConcept entries.

    Attributes:
        queryset (QuerySet): Queryset for retrieving all
            ScanReportConcept objects, ordered by their ID.
        serializer_class (Serializer): Serializer class used for
            ScanReportConcept objects.
        pagination_class (Pagination): Custom pagination class for
            paginating results.
        filter_backends (list): List of filter backends used for
            filtering query results.
        filterset_fields (dict): Dictionary defining the fields that
            can be filtered and the filtering operations allowed.

    Methods:
        get(request, *args, **kwargs):
            Handles GET requests to retrieve a list of
            ScanReportConcept objects.

        post(request, *args, **kwargs):
            Handles POST requests to create a new ScanReportConcept
            object. Includes validation for:
                - Ensuring the associated table exists and has
                  `person_id` and `date_event` set.
                - Ensuring the referenced concept exists in the
                  database.
                - Validating the data type of the field for concepts
                  with the "Observation" domain.
                - Ensuring the destination table for the concept is
                  valid (skipped for the "No matching concept"
                  concept_id 0, which is a review marker and never
                  generates mapping rules).
                - Preventing multiple concepts with the same ID from
                  being added to the same object.
                - Preventing more than one concept of the same
                  Person domain (Gender, Race, or Ethnicity) from
                  being added to the same object, since each domain
                  maps to a single OMOP Person field. Different
                  Person domains may still be combined on one
                  object (e.g. Gender + Ethnicity).
            Returns appropriate error responses for validation
            failures.

    GenericAPIView, ListModelMixin, CreateModelMixin,
    DestroyModelMixin
    """

    queryset = ScanReportConcept.objects.all().order_by("id")
    serializer_class = ScanReportConceptSerializer
    pagination_class = CustomPagination
    filter_backends = [DjangoFilterBackend]
    filterset_fields = {
        "concept__concept_id": ["in", "exact"],
        "object_id": ["in", "exact"],
        "id": ["in", "exact"],
        "content_type": ["in", "exact"],
    }

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)

    def post(self, request, *args, **kwargs):
        body = request.data

        # Extract the content_type
        content_type_str = body.pop("content_type", None)
        # get_by_natural_key hits Django's ContentType cache
        content_type = ContentType.objects.get_by_natural_key(
            "mapping", content_type_str
        )
        body["content_type"] = content_type.id

        # validate person_id and date event are set on table
        table_id = body.pop("table_id", None)
        try:
            # select_related so the person_id/date_event checks below, and the
            # mapping-rule generation after, don't each re-fetch these via a
            # separate query.
            table = ScanReportTable.objects.select_related(
                "scan_report", "person_id", "date_event"
            ).get(pk=table_id)
        except ObjectDoesNotExist:
            return Response(
                {"detail": "Table with the provided ID does not exist."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if not table.person_id and not table.date_event:
            return Response(
                {"detail": "Please set both person_id and date_event on the table."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        elif not table.person_id:
            return Response(
                {"detail": "Please set the person_id on the table."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        elif not table.date_event:
            return Response(
                {"detail": "Please set the date_event on the table."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # validate that the concept exists.
        concept_id = body.get("concept", None)
        try:
            concept = Concept.objects.get(pk=concept_id)
        except ObjectDoesNotExist:
            return Response(
                {"detail": f"Concept id {concept_id} does not exist in our database."},
                status=status.HTTP_404_NOT_FOUND,
            )

        # Get the domain and data type of the field for the check below
        domain = concept.domain_id.lower()
        # Resolve the field the concept is being added to: directly, if
        # added at "SR_Field" level, or via its parent field, if added at
        # "SR_Value" level.
        if content_type_str == "scanreportfield":
            source_field = ScanReportField.objects.get(pk=body["object_id"])
        else:
            source_field = ScanReportValue.objects.get(
                pk=body["object_id"]
            ).scan_report_field
        field_datatype = source_field.type_column

        # On a note / note_nlp table, only columns used for concepts take them
        if is_locked(source_field, source_field.scan_report_table):
            return Response(
                {
                    "detail": locked_message(
                        source_field, source_field.scan_report_table
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # A column whose values fill one field of a note / note_nlp record (e.g.
        # note_type -> note_class_concept_id): each value gets one concept, of
        # any domain, which fills that field only.
        value_field = value_mapped_field(source_field)
        if value_field is not None:
            target = value_field.omop_field.field
            if content_type_str == "scanreportfield":
                return Response(
                    {
                        "detail": f"The values of '{source_field.name}' fill {target}, so map a concept to each value rather than to the whole field."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if ScanReportConcept.objects.filter(
                object_id=body["object_id"], content_type=content_type
            ).exists():
                return Response(
                    {
                        "detail": f"Each value of '{source_field.name}' fills {target}, so it can only have one concept. Remove the current one to change it."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Checking field's datatype for concept with domain Observation
        if (
            value_field is None
            and domain == "observation"
            and field_datatype.lower()
            not in [
                "real",
                "int",
                "tinyint",
                "smallint",
                "bigint",
                "varchar",
                "nvarchar",
                "float",
            ]
        ):
            return Response(
                {
                    "detail": "Concept having 'Observation' domain should be only added to fields having REAL, INT, FLOAT, NVARCHAR or VARCHAR data type."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        # "No matching concept" (concept_id 0) is a review marker, not something
        # Transform can act on - it has no destination table, so skip that lookup
        # and don't generate any mapping rules for it below.
        is_no_matching_concept = concept.concept_id == NO_MATCHING_CONCEPT_ID

        # validate the destination_table
        destination_table = None
        if not is_no_matching_concept and value_field is None:
            destination_table = _find_destination_table(concept, table)
            # On a note_nlp table the concept still becomes a note_nlp record
            if destination_table is None and table.table_role != TableRole.NOTE_NLP:
                return Response(
                    {
                        "detail": "The destination table could not be found or has not been implemented."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Validate that multiple concepts are not being added.
        sr_concept = ScanReportConcept.objects.filter(
            concept=body["concept"],
            object_id=body["object_id"],
            content_type=content_type,
        )
        if sr_concept.exists():
            return Response(
                {
                    "detail": "Can't add multiple concepts of the same id to the same object"
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Gender, Race, and Ethnicity each populate their own single OMOP Person
        # column (gender_concept_id, race_concept_id, ethnicity_concept_id), so
        # combining different Person domains on one field/value is fine - they
        # merge into one Person record. But two concepts of the *same* Person
        # domain (e.g. two Gender concepts) would both target the same column,
        # producing multiple/ambiguous Person records for one person.
        if domain in PERSON_DOMAINS and value_field is None:
            existing_concepts_on_object = ScanReportConcept.objects.filter(
                object_id=body["object_id"],
                content_type=content_type,
            ).select_related("concept")
            if any(
                existing.concept.domain_id.lower() == domain
                for existing in existing_concepts_on_object
            ):
                return Response(
                    {
                        "detail": f"Only one {concept.domain_id} concept can be added per field/value, as it maps to a single OMOP Person field."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        # Create serializer and validate
        serializer = self.get_serializer(data=body, many=isinstance(body, list))
        serializer.is_valid(raise_exception=True)

        # Wrap the create + rule-generation writes in one transaction: if rule
        # generation fails, roll back the ScanReportConcept too instead of leaving
        # it orphaned without any mapping rules.
        with transaction.atomic():
            self.perform_create(serializer)

            model = serializer.instance
            # We already fetched this Concept above; assign it so serializing the
            # response below doesn't re-fetch it via the FK.
            model.concept = concept
            rules = save_mapping_rules(
                model,
                destination_table=destination_table,
                source_field=source_field,
                source_table=table,
            )
            if not rules and not is_no_matching_concept:
                transaction.set_rollback(True)
                return Response(
                    {"detail": "Rule could not be saved."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        record_activity(
            scope_type=ScopeType.SCAN_REPORT,
            scope_id=table.scan_report_id,
            verb=Verb.MAPPING_ADDED,
            actor=request.user,
            object_type=content_type_str,
            object_id=body["object_id"],
            detail={
                "concept_id": concept.concept_id,
                "concept_name": concept.concept_name,
                "table_name": source_field.scan_report_table.name,
                "field_name": source_field.name,
            },
        )

        headers = self.get_success_headers(serializer.data)
        # Serialize with the concept nested (rather than just its id) so the
        # frontend can render the new concept tag immediately, without a
        # follow-up request.
        response_data = ScanReportConceptSerializerV2(model).data
        return Response(response_data, status=status.HTTP_201_CREATED, headers=headers)

    def perform_create(self, serializer):
        """
        Override perform_create to set the created_by field to the current user.
        """
        serializer.save(
            created_by=self.request.user,
            mapping_tool="carrot-mapper",
            mapping_tool_version=version("api"),
        )


class ScanReportConceptDetailV2(GenericAPIView, DestroyModelMixin):
    """
    A view for handling detailed operations on ScanReportConcept objects.

    This view provides functionality for retrieving and deleting
    individual ScanReportConcept instances.

    Attributes:
        model (Model): The model associated with this view, which is
            ScanReportConcept.
        queryset (QuerySet): The queryset used to retrieve
            ScanReportConcept objects.
        serializer_class (Serializer): The serializer class used for
            serializing and deserializing ScanReportConcept objects.

    Methods:
        delete(request, *args, **kwargs):
            Handles DELETE requests to delete a specific
            ScanReportConcept instance. Delegates the deletion logic
            to the `destroy` method provided by DestroyModelMixin.
    """

    model = ScanReportConcept
    queryset = ScanReportConcept.objects.all()
    serializer_class = ScanReportConceptSerializer

    def delete(self, request, *args, **kwargs):
        instance: ScanReportConcept = self.get_object()

        content_object = instance.content_object
        source_field = (
            content_object.scan_report_field
            if isinstance(content_object, ScanReportValue)
            else content_object
        )
        scan_report_query = SCAN_REPORT_QUERIES.get(type(content_object))
        scan_report = scan_report_query(content_object) if scan_report_query else None
        object_type = instance.content_type.model
        object_id = instance.object_id
        concept_id = instance.concept.concept_id
        concept_name = instance.concept.concept_name
        table_name = source_field.scan_report_table.name
        field_name = source_field.name

        response = self.destroy(request, *args, **kwargs)

        if scan_report is not None:
            record_activity(
                scope_type=ScopeType.SCAN_REPORT,
                scope_id=scan_report.id,
                verb=Verb.MAPPING_DELETED,
                actor=request.user,
                object_type=object_type,
                object_id=object_id,
                detail={
                    "concept_id": concept_id,
                    "concept_name": concept_name,
                    "table_name": table_name,
                    "field_name": field_name,
                },
            )

        return response


class MappingRulesList(ScanReportPermissionMixin, APIView):
    """
    API View to handle operations related to mapping rules.

    This view provides functionality to retrieve mapping rules in a
    specific format or generate an SVG representation of the mapping
    rules DAG (Directed Acyclic Graph).

    Methods:
        post(request, *args, **kwargs):
            Handles POST requests to either retrieve mapping rules in
            JSON format or generate an SVG representation of the
            mapping rules DAG.

            Request Parameters:
                - get_svg (optional, boolean): If provided and set to
                  true, the response will include an SVG representation
                  of the mapping rules DAG.

            Request Body (JSON):
                - get_svg (optional, boolean): Same as the request
                  parameter.

            Responses:
                - 200 OK: Returns an SVG image if `get_svg` is provided.
                - 400 Bad Request: Returns an error message if the
                  request parameters are invalid.

        get_queryset():
            Retrieves the queryset of mapping rules based on the
            provided search term.

            Query Parameters:
                - pk (optional, integer): The primary key of the scan
                  report to filter mapping rules by. If not provided,
                  all mapping rules are returned.

            Returns:
                - QuerySet: A filtered queryset of MappingRule objects
                  ordered by concept, OMOP table, OMOP field, source
                  table, and source field.
    """

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="get_svg",
                type=OpenApiTypes.BOOL,
                description="Set to true to get an SVG of the mapping rules DAG.",
            )
        ],
        responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT},
    )
    def post(self, request, *args, **kwargs):
        try:
            body = request.data
        except ValueError:
            body = {}
        if request.POST.get("get_svg") is not None or body.get("get_svg") is not None:
            qs = self.get_queryset()
            output = get_mapping_rules_json(qs)

            # use make dag svg image
            svg = make_dag(output["cdm"])
            return HttpResponse(svg, content_type="image/svg+xml")
        else:
            return Response(
                {"error": "Invalid request parameters"},
                status=status.HTTP_400_BAD_REQUEST,
            )

    def get_queryset(self):
        qs = MappingRule.objects.all()
        search_term = self.kwargs.get("pk")

        if search_term is not None:
            qs = qs.filter(scan_report__id=search_term).order_by(
                "concept",
                "omop_field__table",
                "omop_field__field",
                "source_field__name",
            )

        return qs


class RulesListV2(ScanReportPermissionMixin, GenericAPIView, ListModelMixin):
    """
    A view that provides a paginated list of MappingRule objects
    filtered by the ID of a related ScanReport. This view does not
    use a serializer class directly but instead processes the
    queryset and pagination manually.

    Attributes:
        queryset (QuerySet): The base queryset for MappingRule objects,
            ordered by ID.
        pagination_class (CustomPagination): The pagination class used
            for paginating results.
        filter_backends (list): A list of filter backends applied to
            the queryset.
        http_method_names (list): Allowed HTTP methods for this view.

    Methods:
        get_queryset():
            Retrieves the queryset filtered by the ScanReport ID
            provided in the URL kwargs.
        get(request, *args, **kwargs):
            Handles GET requests and returns a paginated list of
            MappingRule objects.
        list(request, *args, **kwargs):
            Custom implementation of the list method to handle
            pagination and filtering manually. Processes MappingRule
            objects to include additional details about related
            fields (e.g., destination_table, source_field).
    """

    queryset = MappingRule.objects.all().order_by("id")
    pagination_class = CustomPagination
    filter_backends = [DjangoFilterBackend]
    http_method_names = ["get"]

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="p",
                type=OpenApiTypes.INT,
                description="Page number for pagination.",
            ),
            OpenApiParameter(
                name="page_size",
                type=OpenApiTypes.INT,
                description="Number of items per page.",
            ),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get_queryset(self):
        _id = self.kwargs["pk"]
        queryset = self.queryset
        if _id is not None:
            queryset = queryset.filter(scan_report__id=_id)
        return queryset

    def get(self, request, *args, **kwargs):
        return self.list(request, *args, **kwargs)

    def list(self, request, *args, **kwargs):
        """
        This is a somewhat strange way of doing things (because we don't use a serializer class,
        but seems to be a limitation of how django handles the combination of pagination and
        filtering on ID of a model (ScanReport) that's not that being returned (MappingRule).

        Instead, this is in effect a ListSerializer for MappingRule but that only works for in
        the scenario we have. This means that get_mapping_rules_list() must now handle pagination
        directly.
        """
        queryset = self.queryset
        _id = self.kwargs["pk"]
        # Filter on ScanReport ID
        if _id is not None:
            queryset = queryset.filter(scan_report__id=_id)
        count = queryset.count()

        # Get subset of mapping rules that fit onto the page to be displayed
        p = self.request.query_params.get("p", 1)
        page_size = self.request.query_params.get("page_size", 30)
        rules = get_mapping_rules_list(
            queryset, page_number=int(p), page_size=int(page_size)
        )

        # Process all rules
        for rule in rules:
            rule["destination_table"] = {
                "id": int(str(rule["destination_table"])),
                "name": rule["destination_table"].table,
            }

            rule["destination_field"] = {
                "id": int(str(rule["destination_field"])),
                "name": rule["destination_field"].field,
            }

            rule["domain"] = {
                "name": rule["domain"],
            }

            rule["source_table"] = {
                "id": int(str(rule["source_table"])),
                "name": rule["source_table"].name,
            }

            rule["source_field"] = {
                "id": int(str(rule["source_field"])),
                "name": rule["source_field"].name,
            }

        return Response(data={"count": count, "results": rules})


class SummaryRulesListV2(RulesListV2):
    """
    A view that provides a paginated list of MappingRule objects
    filtered by the ID of a related ScanReport.
    This view does not use a serializer class directly but instead
    processes the queryset and pagination manually.

    Attributes:
        queryset (QuerySet): The base queryset for MappingRule objects,
            ordered by ID.
        pagination_class (CustomPagination): The pagination class used for
            paginating results.
        filter_backends (list): A list of filter backends applied to the
            queryset.
        http_method_names (list): Allowed HTTP methods for this view.

    Methods:
        get_queryset():
            Retrieves the queryset filtered by the ScanReport ID provided
            in the URL kwargs.
        get(request, *args, **kwargs):
            Handles GET requests and returns a paginated list of
            MappingRule objects.
        list(request, *args, **kwargs):
            Custom implementation of the list method to handle pagination
            and filtering manually. Processes MappingRule objects to
            include additional details about related fields (e.g.,
            destination_table, source_field).
    """

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="p",
                type=OpenApiTypes.INT,
                description="Page number for pagination.",
            ),
            OpenApiParameter(
                name="page_size",
                type=OpenApiTypes.INT,
                description="Number of items per page.",
            ),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    def list(self, request, *args, **kwargs):
        # Get p and page_size from query_params
        p = self.request.query_params.get("p", 1)
        page_size = self.request.query_params.get("page_size", 20)
        # Get queryset
        queryset = self.get_queryset()

        # Directly filter OmopField objects that end with "_concept_id" but not "_source_concept_id"
        omop_fields_queryset = OmopField.objects.filter(
            pk__in=queryset.values_list("omop_field_id", flat=True),
            field__endswith="_concept_id",
        ).exclude(
            Q(field__endswith="_source_concept_id")
            | Q(field__endswith="value_as_concept_id")
        )

        ids_list = omop_fields_queryset.values_list("id", flat=True)
        # Filter the queryset based on valid omop_field_ids
        filtered_queryset = queryset.filter(omop_field_id__in=ids_list)
        count = filtered_queryset.count()
        # Get the rules list based on the filtered queryset
        rules = get_mapping_rules_list(
            filtered_queryset, page_number=int(p), page_size=int(page_size)
        )
        # Process rules
        for rule in rules:
            rule["destination_table"] = {
                "id": int(str(rule["destination_table"])),
                "name": rule["destination_table"].table,
            }

            rule["destination_field"] = {
                "id": int(str(rule["destination_field"])),
                "name": rule["destination_field"].field,
            }

            rule["domain"] = {
                "name": rule["domain"],
            }

            rule["source_table"] = {
                "id": int(str(rule["source_table"])),
                "name": rule["source_table"].name,
            }

            rule["source_field"] = {
                "id": int(str(rule["source_field"])),
                "name": rule["source_field"].name,
            }

        return Response(data={"count": count, "results": rules})


class AnalyseRulesV2(ScanReportPermissionMixin, GenericAPIView, RetrieveModelMixin):
    """
    A view for retrieving the analysis of rules for a specific
    scan report. This view allows users to obtain detailed
    information about the rules associated with a scan report,
    including their status and other relevant details.

    Attributes:
        queryset (QuerySet): The base queryset for ScanReport objects.
        serializer_class (Serializer): The serializer class used for
            serializing the response.
        filter_backends (list): A list of filter backends applied to
            the queryset.
        filterset_fields (dict): A dictionary defining the fields that
            can be filtered.
    """

    queryset = ScanReport.objects.all()
    serializer_class = GetRulesAnalysis
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["id"]


class DownloadScanReportViewSet(ScanReportPermissionMixin, viewsets.ViewSet):
    """
    A ViewSet for handling the download of scan reports.
    Methods:
        list(request, pk):
            Handles the retrieval and download of a specific scan report
            based on its primary key (pk). This method is not intended to
            behave as a typical list view.
    Methods Details:
        list(request, pk):
            Args:
                request (HttpRequest): The HTTP request object.
                pk (int): The primary key of the scan report to be downloaded.
            Returns:
                HttpResponse: A response containing the scan report file as an
                attachment with the appropriate content type and disposition.
            Raises:
                ScanReport.DoesNotExist: If no scan report is found with the given primary key.
    """

    @extend_schema(
        request=OpenApiTypes.OBJECT,
        responses={
            200: OpenApiTypes.OBJECT,
            404: OpenApiTypes.OBJECT,
        },
        description="Download a specific scan report.",
    )
    def list(self, request, pk):
        # TODO: This should not be a list view...
        scan_report = ScanReport.objects.get(id=pk)
        blob_name = scan_report.name
        scan_report_blob = storage_service.get_file(blob_name, "scan-reports")

        response = HttpResponse(
            scan_report_blob,
            content_type="application/octet-stream",
        )
        response["Content-Disposition"] = f'attachment; filename="{blob_name}"'

        return response


class ScanReportPermissionView(APIView):
    """
    Handles API requests to retrieve the permissions a user has on a
    specific scan report.

    Methods:
        get(request, pk):
            Retrieves the permissions for the user on the scan report
            identified by the given primary key (pk).

    Args:
        request (Request): The HTTP request object containing user and
            request data.
        pk (int): The primary key of the scan report for which
            permissions are being retrieved.

    Returns:
        Response: A JSON response containing the user's permissions on
            the scan report, with an HTTP status code of 200 (OK).
    """

    @extend_schema(
        request=OpenApiTypes.OBJECT,
        responses={
            200: OpenApiTypes.OBJECT,
            404: OpenApiTypes.OBJECT,
        },
        description="Retrieve user permissions on a specific scan report.",
    )
    def get(self, request, pk):
        permissions = get_user_permissions_on_scan_report(request, pk)

        return Response({"permissions": permissions}, status=status.HTTP_200_OK)


class HealthCheckView(APIView):
    """
    A simple health check endpoint that returns 200 OK.
    This endpoint is used by Docker health checks to verify the service is running.
    """

    permission_classes = [AllowAny]

    def get(self, request):
        return Response(
            {"status": "healthy", "version": version("api")}, status=status.HTTP_200_OK
        )
