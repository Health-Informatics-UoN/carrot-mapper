import uuid

from data.models import Concept
from django.conf import settings
from django.contrib.contenttypes.fields import GenericForeignKey, GenericRelation
from django.contrib.contenttypes.models import ContentType
from django.db import models
from django.db.models.constraints import UniqueConstraint

STATUS_LIVE = "LIVE"
STATUS_ARCHIVED = "ARCHIVED"
STATUS_CHOICES = [
    (STATUS_LIVE, "Live"),
    (STATUS_ARCHIVED, "Archived"),
]


class CreationType(models.TextChoices):
    Manual = "M", "Manual"
    Vocab = "V", "Vocab"
    Reuse = "R", "Reuse"
    Matched = "X", "Matched"


class TableRole(models.TextChoices):
    """
    What a Scan Report Table's rows become in the OMOP CDM.

    - STANDARD: records in the table each mapped concept's domain points to.
    - DEATH: mapped concepts go to the death table (cause of death).
    - NOTE: one note record per row, built from the table's field mappings.
    - NOTE_NLP: one note_nlp record per mapped concept on a row (e.g. an NLP
      system's SNOMED output), linked to its note, as well as the usual
      domain records for the concept.
    """

    STANDARD = "standard", "Standard"
    DEATH = "death", "Death"
    NOTE = "note", "Note"
    NOTE_NLP = "note_nlp", "Note NLP"


class VisibilityChoices(models.TextChoices):
    PUBLIC = "PUBLIC", "Public"
    RESTRICTED = "RESTRICTED", "Restricted"


class BaseModel(models.Model):
    """
    Abstract base model that provides common fields for all models.

    Attributes:
        created_at (DateTimeField): The timestamp when the object was created.
        updated_at (DateTimeField): The timestamp when the object was last updated.
    """

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class UploadStatus(models.Model):
    value = models.CharField(max_length=64)
    display_name = models.CharField(max_length=64)


class MappingStatus(models.Model):
    value = models.CharField(max_length=64, db_index=True)
    display_name = models.CharField(max_length=64)


class DataPartner(BaseModel):
    """
    Model for a DataPartner.

    Attributes:
        name (CharField): The name of the data partner, limited to 64 characters.
    """

    name = models.CharField(max_length=64)

    class Meta:
        verbose_name = "Data Partner"
        verbose_name_plural = "Data Partners"
        constraints = [
            UniqueConstraint(fields=["name"], name="datapartner_name_unique")
        ]
        app_label = "mapping"

    def __str__(self):
        return str(self.id)


class OmopTable(BaseModel):
    """
    Model for a OmopTable.

    Attributes:
        table: Name of the linking table.
    """

    table = models.CharField(max_length=64, db_index=True)

    class Meta:
        app_label = "mapping"

    def __str__(self):
        return str(self.id)


class OmopField(BaseModel):
    """
    Model for an OmopField.

    Attributes:
        table: FK to `OmopTable`
        field: name of the linking field.
    """

    table = models.ForeignKey(OmopTable, on_delete=models.CASCADE)
    field = models.CharField(max_length=64)

    class Meta:
        app_label = "mapping"
        indexes = [
            models.Index(fields=["table", "field"], name="idx_omop_table_field"),
        ]

    def __str__(self):
        return str(self.id)


class ScanReportConcept(BaseModel):
    """
    Model for Concepts informed by the user or automatic tools.
    It uses a generic relation to connect it to a ScanReportValue or ScanReportValue
    """

    concept = models.ForeignKey(Concept, on_delete=models.DO_NOTHING)
    # The concept in the source vocabulary that `concept` was derived from, e.g.
    # the SNOMED/ICD10 concept a value's code was looked up as before following
    # "Maps to" to the standard `concept`. Rules for `<domain>_source_concept_id`
    # use this when set, and fall back to `concept` when it is null (manual
    # mappings, and concepts created before this field existed).
    source_concept = models.ForeignKey(
        Concept,
        on_delete=models.DO_NOTHING,
        null=True,
        blank=True,
        related_name="+",
        help_text="Source vocabulary concept that `concept` was mapped from",
    )
    content_type = models.ForeignKey(ContentType, on_delete=models.CASCADE)
    object_id = models.PositiveIntegerField()
    content_object = GenericForeignKey()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        blank=True,
        null=True,
    )
    confidence = models.DecimalField(
        max_digits=3,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Confidence score for the mapping rule",
    )
    description = models.TextField(
        blank=True,
        null=True,
        help_text="Description of the mapping rule",
    )
    mapping_tool = models.CharField(
        max_length=128,
        blank=True,
        null=True,
        default="carrot-mapper",
        help_text="Name of the tool used to create this mapping",
    )
    mapping_tool_version = models.CharField(
        max_length=128,
        blank=True,
        null=True,
        help_text="Version of the mapping tool used",
    )

    # save how the mapping rule was created
    creation_type = models.CharField(
        max_length=1,
        choices=CreationType.choices,
        default=CreationType.Manual,
        db_index=True,
    )

    class Meta:
        app_label = "mapping"
        indexes = [
            models.Index(
                fields=["object_id", "content_type"],
                name="idx_sr_concept_obj_content",
            ),
            models.Index(
                fields=["object_id", "content_type", "concept"],
                name="idx_src_obj_content_concept",
            ),
            models.Index(
                fields=["creation_type", "content_type"],
                name="idx_src_creation_content",
            ),
        ]

    def __str__(self):
        return str(self.id)


class ScanReport(BaseModel):
    """
    Model for a Scan Report.
    """

    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        blank=True,
        null=True,
    )
    name = models.CharField(max_length=256)  # TODO: rename to `file_name`
    dataset = models.CharField(max_length=128)  # TODO: rename to `name`
    description = models.TextField(blank=True, null=True)
    hidden = models.BooleanField(default=False)
    upload_status = models.ForeignKey(
        "UploadStatus",
        null=True,
        blank=True,
        on_delete=models.DO_NOTHING,
        related_name="upload_status",
    )
    upload_status_details = models.TextField(null=True, blank=True)
    mapping_status = models.ForeignKey(
        "MappingStatus",
        null=True,
        blank=True,
        on_delete=models.DO_NOTHING,
        related_name="mapping_status",
    )
    data_dictionary = models.ForeignKey(
        "DataDictionary",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="data_dictionary",
    )
    # TODO: rename to `dataset`
    parent_dataset = models.ForeignKey(
        "Dataset",
        on_delete=models.CASCADE,
        related_name="scan_reports",
        related_query_name="scan_report",
        null=True,
        blank=True,
    )
    visibility = models.CharField(
        max_length=10,
        choices=VisibilityChoices.choices,
        default=VisibilityChoices.PUBLIC,
    )
    viewers = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name="scanreport_viewings",
        related_query_name="scanreport_viewing",
        blank=True,
    )
    editors = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name="scanreport_editors",
        related_query_name="scanreport_editor",
        blank=True,
    )
    # Globally unique, unlike the database id, which every Carrot instance
    # numbers from 1. Identifies the scan report outside this instance, e.g. in
    # the mapping_set_id of its SSSOM exports and registry publishes.
    uuid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)

    class Meta:
        app_label = "mapping"
        indexes = [
            models.Index(
                fields=["parent_dataset", "hidden"],
                name="idx_sr_dataset_hidden",
            ),
            models.Index(
                fields=["parent_dataset", "hidden", "mapping_status"],
                name="idx_sr_dataset_status",
            ),
        ]

    def __str__(self):
        return str(self.id)


class ScanReportTable(BaseModel):
    """
    Model for a Scan Report Table
    """

    scan_report = models.ForeignKey(ScanReport, on_delete=models.CASCADE)
    name = models.CharField(max_length=256, db_index=True)
    table_role = models.CharField(
        max_length=16,
        choices=TableRole.choices,
        default=TableRole.STANDARD,
        # Also a database default: tables are created with raw SQL when a scan
        # report is processed (Airflow), which doesn't set the role
        db_default=TableRole.STANDARD,
        help_text="What this table's rows become in the OMOP CDM",
    )
    # Written to the <table>_type_concept_id field of every record built from
    # this table, e.g. 32858 (NLP) for a note_nlp table.
    type_concept = models.ForeignKey(
        Concept,
        on_delete=models.DO_NOTHING,
        null=True,
        blank=True,
        related_name="+",
        help_text="Type concept for every record built from this table",
    )

    # Quick notes:
    # - "ScanReportField", instead of ScanReportField,
    #    because ScanReportField has yet been defined, so you get a crash
    #    Using the quotes to look up via the name, works just fine
    # - related_name needed to be set because of
    #   https://stackoverflow.com/questions/41595364/fields-e304-reverse-accessor-clashes-in-django
    person_id = models.ForeignKey(
        "ScanReportField",
        on_delete=models.DO_NOTHING,
        null=True,
        blank=True,
        related_name="person_id",
    )
    date_event = models.ForeignKey(
        "ScanReportField",
        on_delete=models.DO_NOTHING,
        null=True,
        blank=True,
        related_name="date_event",
    )
    trigger_reuse = models.BooleanField(default=True)

    class Meta:
        app_label = "mapping"

    def __str__(self):
        return str(self.id)

    @property
    def death_table(self) -> bool:
        """Deprecated: whether the table has the death role. Use table_role."""
        return self.table_role == TableRole.DEATH


class MappingRecommendation(BaseModel):
    # These two fields are required for a generic relation
    content_type = models.ForeignKey(ContentType, on_delete=models.CASCADE)
    object_id = models.PositiveIntegerField()
    content_object = GenericForeignKey("content_type", "object_id")

    concept = models.ForeignKey(Concept, on_delete=models.CASCADE)
    score = models.FloatField(null=True, blank=True)

    # Store tool information directly
    tool_name = models.CharField(
        max_length=128,
        help_text="Name of the AI tool that generated this recommendation",
    )
    tool_version = models.CharField(
        max_length=64,
        help_text="Version of the AI tool that generated this recommendation",
    )

    class Meta:
        app_label = "mapping"
        indexes = [
            models.Index(
                fields=["tool_name", "tool_version"], name="idx_mappingrec_tool_info"
            ),
        ]


class ScanReportField(BaseModel):
    """
    Model for a Scan Report Field.
    """

    scan_report_table = models.ForeignKey(ScanReportTable, on_delete=models.CASCADE)
    name = models.CharField(max_length=2048, db_index=True)
    description_column = models.CharField(max_length=512)
    type_column = models.CharField(max_length=32)
    ignore_column = models.CharField(max_length=64, blank=True, null=True)
    is_patient_id = models.BooleanField(default=False)
    is_ignore = models.BooleanField(default=False)
    classification_system = models.CharField(max_length=64, blank=True, null=True)
    pass_from_source = models.BooleanField(default=True)
    field_description = models.CharField(max_length=256, blank=True, null=True)
    # A note table's columns only take concepts where their use calls for it
    # (see services/column_uses.py). Columns of standard and death tables always
    # do, whatever this says. The database default is for Airflow's raw SQL.
    map_to_concepts = models.BooleanField(
        default=False,
        db_default=False,
        help_text="On a note table: concepts on this column make records, as on a standard table",
    )
    concepts = GenericRelation(ScanReportConcept)
    mapping_recommendations = GenericRelation(MappingRecommendation)

    class Meta:
        app_label = "mapping"

    def __str__(self):
        return str(self.id)


class ScanReportTableFieldMapping(BaseModel):
    """
    A table-level mapping from a source column, or a constant, to an OMOP field.

    Used for fields that aren't driven by concept mapping, such as note_text or
    note_nlp.lexical_variant, and for fixed values such as
    note_class_concept_id or nlp_system. Exactly one of `source_field` and
    `constant_value` is set.

    A *_concept_id field can instead take its concept from the values of
    `source_field` (`map_values`): those values are mapped to concepts like any
    other field's values, and the concepts fill this field only.

    A note_nlp table's note_nlp_concept_id can instead name the vocabulary its
    `source_field` holds codes of (`vocabulary_id`, e.g. SNOMED codes such as
    22298006, not OMOP concept ids). Carrot Transform looks up each code's
    concept, so no concepts are mapped in Mapper.

    The OMOP id fields linking notes are mapped to the source column holding the
    note's key: `note.note_id` names the key on a note table, and
    `note_nlp.note_id` the column on a note_nlp table that refers to it.
    """

    scan_report_table = models.ForeignKey(
        ScanReportTable, on_delete=models.CASCADE, related_name="field_mappings"
    )
    omop_field = models.ForeignKey(OmopField, on_delete=models.CASCADE)
    source_field = models.ForeignKey(
        ScanReportField,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="+",
    )
    constant_value = models.CharField(max_length=255, null=True, blank=True)
    # For a *_concept_id field: the values of `source_field` are mapped to
    # concepts (as ScanReportConcepts on its values, like any other field), and
    # each record gets the concept its value maps to.
    map_values = models.BooleanField(default=False, db_default=False)
    # For a note_nlp table's note_nlp_concept_id: `source_field` holds codes of
    # this OMOP vocabulary (its concept_code values), looked up by Transform.
    vocabulary_id = models.CharField(max_length=20, null=True, blank=True)

    class Meta:
        app_label = "mapping"
        constraints = [
            UniqueConstraint(
                # Only term_modifiers takes more than one column; the API checks
                # the rest (FieldSpec.multiple)
                fields=["scan_report_table", "omop_field", "source_field"],
                name="sr_table_field_mapping_unique",
            )
        ]

    def __str__(self):
        return str(self.id)


class NlpLinkSettings(BaseModel):
    """
    How the domain records derived from a note_nlp table's rows (e.g.
    conditions) are linked to their note_nlp records in fact_relationship.

    The derived records' own domain concepts come from the vocabulary's
    domain table; the note_nlp records' domain and the relationships are set
    here. Without them, derived records are still only written for rows that
    give a note_nlp record, but aren't linked.
    """

    scan_report_table = models.OneToOneField(
        ScanReportTable, on_delete=models.CASCADE, related_name="nlp_link"
    )
    source_domain_concept = models.ForeignKey(
        Concept,
        on_delete=models.DO_NOTHING,
        null=True,
        blank=True,
        related_name="+",
        help_text="Domain concept for note_nlp records in fact_relationship",
    )
    relationship_concept = models.ForeignKey(
        Concept,
        on_delete=models.DO_NOTHING,
        null=True,
        blank=True,
        related_name="+",
        help_text="Relationship from a note_nlp record to a record derived from it",
    )
    reverse_relationship_concept = models.ForeignKey(
        Concept,
        on_delete=models.DO_NOTHING,
        null=True,
        blank=True,
        related_name="+",
        help_text="Relationship from a derived record back to its note_nlp record",
    )
    # Set when someone has checked that none need excluding. Without this or any
    # exclusions the table isn't exported, as negated or family-history terms
    # would become the patient's conditions.
    all_terms_apply = models.BooleanField(
        default=False,
        db_default=False,
        help_text="Every term is about the patient, so none are excluded",
    )

    class Meta:
        app_label = "mapping"

    def __str__(self):
        return str(self.id)

    @property
    def is_complete(self) -> bool:
        return bool(
            self.source_domain_concept_id
            and self.relationship_concept_id
            and self.reverse_relationship_concept_id
        )


class NlpDerivedRecordExclusion(BaseModel):
    """
    On a note_nlp table: rows whose `source_field` holds one of
    `excluded_values` (compared case-insensitively) give a note_nlp record but
    no derived domain records, e.g. negated or family-history terms.
    """

    scan_report_table = models.ForeignKey(
        ScanReportTable, on_delete=models.CASCADE, related_name="nlp_exclusions"
    )
    source_field = models.ForeignKey(
        ScanReportField, on_delete=models.CASCADE, related_name="+"
    )
    excluded_values = models.JSONField(default=list)

    class Meta:
        app_label = "mapping"
        constraints = [
            UniqueConstraint(
                fields=["scan_report_table", "source_field"],
                name="nlp_exclusion_unique_field",
            )
        ]

    def __str__(self):
        return str(self.id)


class MappingRule(BaseModel):
    """
    Model for a Mapping Rule.
    """

    # save the scan_report link to make it easier when performing lookups on scan_report_id
    scan_report = models.ForeignKey(ScanReport, on_delete=models.CASCADE)

    # connect the rule to a destination_field (and therefore destination_table)
    # e.g. condition_concept_id
    omop_field = models.ForeignKey(OmopField, on_delete=models.CASCADE)

    # connect the rule with a source_field (and therefore source_table)
    source_field = models.ForeignKey(
        ScanReportField, on_delete=models.CASCADE, null=True, blank=True
    )
    concept = models.ForeignKey(ScanReportConcept, on_delete=models.CASCADE)
    approved = models.BooleanField(default=False)

    class Meta:
        app_label = "mapping"
        indexes = [
            models.Index(
                fields=["scan_report", "concept"],
                name="idx_mappingrule_sr_concept",
            ),
            models.Index(
                fields=["omop_field", "source_field"],
                name="idx_maprule_omop_scr_fields",
            ),
        ]

    def __str__(self):
        return str(self.id)


class ScanReportValue(BaseModel):
    """
    Model for a Scan Report Value.
    """

    scan_report_field = models.ForeignKey(ScanReportField, on_delete=models.CASCADE)
    value = models.CharField(max_length=2048, db_index=True)
    frequency = models.IntegerField()
    conceptID = models.IntegerField(default=-1)  # TODO rename it to concept_id
    concepts = GenericRelation(ScanReportConcept)
    value_description = models.CharField(
        max_length=512, blank=True, null=True, db_index=True
    )
    mapping_recommendations = GenericRelation(MappingRecommendation)

    class Meta:
        app_label = "mapping"
        indexes = [
            models.Index(
                fields=["scan_report_field", "value"],
                name="idx_sr_value_field_value",
            ),
        ]

    def __str__(self):
        return str(self.id)


class DataDictionary(BaseModel):
    """
    Model for a Data Dictionary file.
    """

    name = models.CharField(max_length=256, blank=True, null=True)

    class Meta:
        app_label = "mapping"

    def __str__(self):
        return str(self.id)


class DataDictionaryEntry(models.Model):
    """
    A single row from an uploaded data dictionary CSV.

    Keeping rows separately lets API and Airflow consumers query dictionary
    metadata without downloading the original file.
    """

    data_dictionary = models.ForeignKey(
        DataDictionary, on_delete=models.CASCADE, related_name="entries"
    )
    row_number = models.PositiveIntegerField()
    table_name = models.CharField(max_length=256)
    field_name = models.CharField(max_length=2048)
    code = models.TextField(blank=True, default="")
    value = models.TextField(blank=True, default="")
    domain = models.TextField(blank=True, default="")

    class Meta:
        app_label = "mapping"
        ordering = ("row_number", "id")
        constraints = [
            UniqueConstraint(
                fields=["data_dictionary", "row_number"],
                name="dd_entry_row_unique",
            )
        ]
        indexes = [
            models.Index(
                fields=["data_dictionary", "table_name"],
                name="idx_ddentry_dict_table",
            )
        ]

    def __str__(self):
        return f"{self.data_dictionary_id}:{self.row_number}"


class Dataset(BaseModel):
    """
    Model for datasets which contain scan reports.
    """

    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True, null=True)
    data_partner = models.ForeignKey(
        DataPartner,
        on_delete=models.CASCADE,
        related_name="datasets",
        related_query_name="dataset",
    )
    visibility = models.CharField(
        max_length=10,
        choices=VisibilityChoices.choices,
        default=VisibilityChoices.PUBLIC,
    )
    viewers = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name="dataset_viewings",
        related_query_name="dataset_viewing",
        blank=True,
    )
    admins = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name="dataset_admins",
        related_query_name="dataset_admin",
        blank=True,
    )
    editors = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name="dataset_editors",
        related_query_name="dataset_editor",
        blank=True,
    )
    hidden = models.BooleanField(default=False, db_index=True)
    # `projects` field added by M2M field in `Project`
    # `scan_reports` field added by FK field in `ScanReport`

    class Meta:
        verbose_name = "Dataset"
        verbose_name_plural = "Datasets"
        app_label = "mapping"

    def __str__(self) -> str:
        return str(self.id)


class Project(BaseModel):
    """
    Model for projects which are made up of datasets.
    """

    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True, null=True)
    datasets = models.ManyToManyField(
        Dataset, related_name="projects", related_query_name="project", blank=True
    )
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL, related_name="projects", related_query_name="project"
    )
    admins = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name="project_admins",
        related_query_name="project_admin",
        blank=True,
    )

    class Meta:
        verbose_name = "Project"
        verbose_name_plural = "Projects"
        app_label = "mapping"

    def __str__(self) -> str:
        return str(self.id)
