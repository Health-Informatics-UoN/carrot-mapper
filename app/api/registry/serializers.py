from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from registry.import_helpers import job_set_identity
from registry.models import (
    REGISTRY_TERMS_VERSION,
    ImportJob,
    ImportJobStatus,
    License,
    Mapping,
    MappingJustification,
    MappingSet,
    MappingSetSeries,
    Predicate,
    Status,
    Term,
)
from registry.permissions import can_manage_version
from registry.versions import ReleaseType


class LicenseSerializer(serializers.ModelSerializer):
    """
    Expose licence metadata used when
    selecting a registry licence.
    """

    class Meta:
        model = License
        fields = ["id", "license_iri", "label", "is_open", "is_deprecated"]


class RegistryTermsSerializer(serializers.Serializer):
    """
    The publisher's acceptance of the Registry Terms, which every way of
    publishing to the registry requires and records on the ImportJob.
    """

    accept_terms = serializers.BooleanField(
        help_text=(
            "Must be true: the publisher accepts the Carrot Mapping Registry "
            "Terms (/registry/terms). Recorded on the import job."
        ),
    )
    terms_version = serializers.CharField()

    def validate_accept_terms(self, value: bool) -> bool:
        if value is not True:
            raise serializers.ValidationError(
                "You must accept the Carrot Mapping Registry Terms "
                "(/registry/terms) to publish."
            )
        return value

    def validate_terms_version(self, value: str) -> str:
        if value != REGISTRY_TERMS_VERSION:
            raise serializers.ValidationError(
                "The Registry Terms have changed. Reload the page and review them before publishing."
            )
        return value


class ScanReportRegistryPublishSerializer(RegistryTermsSerializer):
    """Set-level metadata for publishing a scan report's mappings to the registry."""

    title = serializers.CharField(
        max_length=500,
        required=False,
        allow_blank=True,
        default="",
        help_text=(
            "Required for the first publish; when blank, later versions keep "
            "the set's first version's title."
        ),
    )
    release_type = serializers.ChoiceField(
        choices=ReleaseType.choices,
        help_text=(
            "Kind of release; the version is the next SemVer of this kind after "
            "the set's highest version (1.0.0 for the first publish)."
        ),
    )
    license = serializers.PrimaryKeyRelatedField(
        queryset=License.objects.filter(is_deprecated=False)
    )
    description = serializers.CharField(required=False, allow_blank=True, default="")
    status = serializers.ChoiceField(
        choices=[Status.DRAFT, Status.PUBLISHED],
        default=Status.PUBLISHED,
        help_text="Status of the mapping set once the import succeeds.",
    )
    include_author_orcid_ids = serializers.BooleanField(
        default=False,
        help_text=(
            "Write the ORCID iD of each mapping's author (author_id) in the "
            "published file. The publishing user's ORCID iD (creator_id) is "
            "always included when their profile has one."
        ),
    )


class MappingSetWithdrawSerializer(serializers.Serializer):
    reason = serializers.CharField(
        max_length=2000,
        help_text="Why the set is withdrawn; shown with the set.",
    )


UPLOAD_STATUS_CHOICES = [Status.DRAFT, Status.PUBLISHED]


class RegistryUploadCheckSerializer(serializers.Serializer):
    """
    An SSSOM file to check without importing it (POST imports/validate/). The
    file must carry its own metadata: fields here are the only request
    options, and anything else is refused rather than ignored. The terms fields
    of an upload are accepted and ignored, so a client can send the same form.
    """

    file = serializers.FileField(allow_empty_file=True)
    status = serializers.ChoiceField(
        choices=UPLOAD_STATUS_CHOICES,
        default=Status.PUBLISHED,
        help_text="The set's status once the import succeeds.",
    )
    ignored_fields = frozenset({"accept_terms", "terms_version"})

    def validate(self, attrs):
        unsupported = set(self.initial_data) - set(self.fields) - self.ignored_fields
        if unsupported:
            raise serializers.ValidationError(
                {name: "This option is not supported." for name in unsupported}
            )
        return attrs


class RegistryUploadSerializer(RegistryTermsSerializer, RegistryUploadCheckSerializer):
    """
    An SSSOM upload (POST imports/): the file, its status once imported, and
    the uploader's acceptance of the Registry Terms. The terms are the
    uploader's consent, not a description of the set, so they come from the
    request; everything else comes from the file.
    """

    ignored_fields = frozenset()


class ValidationIssueSerializer(serializers.Serializer):
    level = serializers.ChoiceField(choices=["error", "warning"])
    code = serializers.CharField()
    message = serializers.CharField()
    line = serializers.IntegerField(required=False)
    column = serializers.CharField(required=False)


class RegistryUploadValidationSerializer(serializers.Serializer):
    valid = serializers.BooleanField()
    issues = ValidationIssueSerializer(many=True)
    set_uri = serializers.CharField()
    set_version = serializers.CharField()
    title = serializers.CharField()
    license = serializers.CharField(
        allow_null=True,
        help_text="The registry License the file's licence matched; null when "
        "it is missing or matched none (see the license_not_allowed issue).",
    )
    description = serializers.CharField(allow_blank=True)


class RegistryUploadAcceptedSerializer(serializers.Serializer):
    import_job_id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=ImportJobStatus.choices)
    set_uri = serializers.CharField(allow_blank=True)
    set_version = serializers.CharField()
    issues = ValidationIssueSerializer(many=True)


class RegistryImportAcceptedSerializer(serializers.Serializer):
    import_job_id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=ImportJobStatus.choices)
    set_version = serializers.CharField()


class NextVersionsSerializer(serializers.Serializer):
    major = serializers.CharField()
    minor = serializers.CharField()
    patch = serializers.CharField()


class RegistryPublishJobSerializer(serializers.Serializer):
    """
    A publish job's progress. error_message is omitted: it holds raw DAG errors.

    series and mapping_set identify the version the job loaded, so a client
    can link to it; both are null until the import has created it.
    """

    import_job_id = serializers.UUIDField(source="id")
    status = serializers.ChoiceField(choices=ImportJobStatus.choices)
    set_version = serializers.CharField(source="params.overrides.set_version")
    series = serializers.SerializerMethodField()
    mapping_set = serializers.SerializerMethodField()

    @staticmethod
    def _loaded_set(job: ImportJob) -> MappingSet | None:
        # Cached on the job, as both fields read it.
        if not hasattr(job, "_loaded_set"):
            job._loaded_set = job.mapping_sets.only("pk", "series_id").first()
        return job._loaded_set

    @extend_schema_field(OpenApiTypes.UUID)
    def get_series(self, obj) -> str | None:
        loaded = self._loaded_set(obj)
        return str(loaded.series_id) if loaded else None

    @extend_schema_field(OpenApiTypes.UUID)
    def get_mapping_set(self, obj) -> str | None:
        loaded = self._loaded_set(obj)
        return str(loaded.pk) if loaded else None


class RegistryPublishVersionsSerializer(serializers.Serializer):
    """
    The scan report's highest version, the next one per release type, and
    its latest publish job (the in-flight one, else the last to finish).
    """

    series_id = serializers.UUIDField(allow_null=True)
    latest_version = serializers.CharField(allow_null=True)
    next_versions = NextVersionsSerializer()
    latest_job = RegistryPublishJobSerializer(allow_null=True)


# ---------------------------------------------------------------------------
# Read: vocabularies
# ---------------------------------------------------------------------------


class PredicateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Predicate
        fields = ["predicate_id", "label", "description", "is_recommended"]


class MappingJustificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = MappingJustification
        fields = ["justification_id", "label", "description"]


# ---------------------------------------------------------------------------
# Read: terms, mapping sets, mappings
# ---------------------------------------------------------------------------


class TermSerializer(serializers.ModelSerializer):
    class Meta:
        model = Term
        fields = [
            "id",
            "canonical_iri",
            "label",
            "kind",
            "prefix",
            "type",
            "category",
            "ext_term_level",
            "ext_source_field",
            "ext_source_value",
        ]


def publisher_name(mapping_set) -> str | None:
    """Display name of the user who published a set: full name, else username."""
    user = mapping_set.publisher
    if user is None:
        return None
    return user.get_full_name() or user.username


class MappingSetBriefSerializer(serializers.ModelSerializer):
    status = serializers.CharField(source="status_id")
    series = serializers.UUIDField(source="series_id", read_only=True)
    set_uri = serializers.CharField(source="series.set_uri", read_only=True)
    license = serializers.CharField(source="license_id", allow_null=True)
    publisher = serializers.SerializerMethodField()

    class Meta:
        model = MappingSet
        fields = [
            "id",
            "series",
            "set_uri",
            "set_version",
            "title",
            "status",
            "license",
            "publisher",
            "subject_source_version",
            "object_source",
            "object_source_version",
            "published_at",
        ]

    def get_publisher(self, obj) -> str | None:
        return publisher_name(obj)


class MappingSetSeriesSerializer(serializers.ModelSerializer):
    """A mapping set and the versions of it the caller may see, newest first."""

    source_scan_report = serializers.PrimaryKeyRelatedField(read_only=True)
    versions = serializers.SerializerMethodField()
    can_add_version = serializers.SerializerMethodField(
        help_text="Whether the caller owns the set, so may add versions to it. "
        "Registry admins and other versions' publishers may not."
    )

    class Meta:
        model = MappingSetSeries
        fields = [
            "id",
            "set_uri",
            "source_scan_report",
            "created_at",
            "versions",
            "can_add_version",
        ]

    def get_can_add_version(self, obj) -> bool:
        # The rule the upload check's set_uri_not_owned enforces.
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return bool(
            user
            and user.is_authenticated
            and obj.publisher_id is not None
            and obj.publisher_id == user.pk
        )

    def get_versions(self, obj) -> list[dict]:
        # Set by the view: only the versions the caller may see.
        return MappingSetBriefSerializer(obj.visible_versions, many=True).data


class ImportJobSerializer(serializers.ModelSerializer):
    """A registry import's progress, for its submitter to poll."""

    origin = serializers.CharField(source="origin_id")
    set_uri = serializers.SerializerMethodField(help_text="The set being imported.")
    set_version = serializers.SerializerMethodField()
    mapping_set = serializers.SerializerMethodField()

    class Meta:
        model = ImportJob
        fields = [
            "id",
            "status",
            "origin",
            "set_uri",
            "set_version",
            "validation_issues",
            "error_message",
            "stats",
            "mapping_set",
            "created_at",
            "started_at",
            "finished_at",
        ]

    def _finished_set(self, job):
        if job.status != ImportJobStatus.SUCCEEDED:
            return None
        mapping_sets = job.mapping_sets.all()
        return mapping_sets[0] if mapping_sets else None

    def get_set_uri(self, job) -> str:
        mapping_set = self._finished_set(job)
        if mapping_set is not None:
            return mapping_set.series.set_uri
        return job_set_identity(job)[0]

    def get_set_version(self, job) -> str:
        mapping_set = self._finished_set(job)
        if mapping_set is not None:
            return mapping_set.set_version
        return job_set_identity(job)[1]

    @extend_schema_field(MappingSetBriefSerializer(allow_null=True))
    def get_mapping_set(self, job):
        # Until the job succeeds, any set it has loaded is not finished.
        if job.status != ImportJobStatus.SUCCEEDED:
            return None
        mapping_sets = job.mapping_sets.all()
        if not mapping_sets:
            return None
        return MappingSetBriefSerializer(mapping_sets[0]).data


class MappingSetListSerializer(serializers.ModelSerializer):
    status = serializers.CharField(source="status_id")
    series = serializers.UUIDField(source="series_id", read_only=True)
    set_uri = serializers.CharField(source="series.set_uri", read_only=True)
    origin = serializers.CharField(source="origin_id")
    license = serializers.CharField(source="license_id", allow_null=True)
    publisher = serializers.SerializerMethodField()
    mapping_count = serializers.IntegerField(read_only=True)
    version_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = MappingSet
        fields = [
            "id",
            "series",
            "set_uri",
            "set_version",
            "title",
            "description",
            "status",
            "origin",
            "license",
            "subject_source",
            "subject_source_version",
            "object_source",
            "object_source_version",
            "creator_ids",
            "publication_date",
            "created_at",
            "published_at",
            "publisher",
            "mapping_count",
            "version_count",
        ]

    def get_publisher(self, obj) -> str | None:
        return publisher_name(obj)


class ImportProvenanceSerializer(serializers.ModelSerializer):
    class Meta:
        model = ImportJob
        fields = ["id", "status", "origin", "started_at", "finished_at", "stats"]


class MappingSetDetailSerializer(MappingSetListSerializer):
    import_job = ImportProvenanceSerializer(allow_null=True)
    source_scan_report = serializers.PrimaryKeyRelatedField(read_only=True)
    subject_count = serializers.IntegerField(read_only=True)
    object_count = serializers.IntegerField(read_only=True)
    has_file = serializers.SerializerMethodField()
    can_manage = serializers.SerializerMethodField(
        help_text="Whether the caller may publish or withdraw this version."
    )

    class Meta(MappingSetListSerializer.Meta):
        fields = MappingSetListSerializer.Meta.fields + [
            "sssom_version",
            "curie_map",
            "extra_metadata",
            "withdrawn_at",
            "withdrawal_reason",
            "import_job",
            "source_scan_report",
            "subject_count",
            "object_count",
            "has_file",
            "can_manage",
        ]

    def get_has_file(self, obj) -> bool:
        return bool(obj.file_key)

    def get_can_manage(self, obj) -> bool:
        request = self.context.get("request")
        return bool(request) and can_manage_version(request.user, obj)


class MappingSerializer(serializers.ModelSerializer):
    subject = TermSerializer()
    predicate = serializers.CharField(source="predicate_id")
    predicate_label = serializers.CharField(source="predicate.label", read_only=True)
    object = TermSerializer()
    mapping_justification = serializers.CharField(source="mapping_justification_id")
    mapping_justification_label = serializers.CharField(
        source="mapping_justification.label", read_only=True
    )
    mapping_set = MappingSetBriefSerializer()

    class Meta:
        model = Mapping
        fields = [
            "id",
            "mapping_set",
            "subject",
            "predicate",
            "predicate_label",
            "predicate_modifier",
            "object",
            "mapping_justification",
            "mapping_justification_label",
            "mapping_cardinality",
            "confidence",
            "author_ids",
            "author_labels",
            "creator_ids",
            "creator_labels",
            "reviewer_ids",
            "mapping_date",
            "publication_date",
            "mapping_source",
            "mapping_provider",
            "subject_source_version",
            "object_source_version",
            "comment",
            "extra_metadata",
            "other",
        ]
