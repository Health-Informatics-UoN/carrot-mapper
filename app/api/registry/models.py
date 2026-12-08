"""
Carrot Mapping Registry (CMR)

Phase 1 data models:

Mapping sets are stored in SSSOM shape: a MappingSet (set-level metadata)
contains many Mappings, each linking a subject Term to an object Term via
a Predicate, with a MappingJustification.
"""

import uuid

from django.conf import settings
from django.contrib.postgres.indexes import GinIndex
from django.db import models
from django.db.models.functions import Now
from mapping.models import ScanReport

# ---------------------------------------------------------------------------
# Reference / controlled vocabulary tables
# ---------------------------------------------------------------------------


# TODO: auto-creating unknown predicates
class Predicate(models.Model):
    """SSSOM predicate, keyed by CURIE, e.g. ``skos:exactMatch``."""

    predicate_id = models.CharField(max_length=255, primary_key=True)
    label = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")
    is_recommended = models.BooleanField(default=False)

    def __str__(self):
        return self.predicate_id


class License(models.Model):
    """
    License under which a mapping set is published, keyed by SPDX license ID.

    A curated allowlist of open licences, seeded by migration
    0010_open_licenses_and_terms_acceptance: for the first launch, the
    public-domain dedications CC0-1.0 and PDDL-1.0 only. The registry hosts
    open-licensed sets only: change the allowlist with a new migration, not by
    hand.
    """

    id = models.CharField(max_length=255, primary_key=True)
    license_iri = models.URLField(max_length=500, unique=True)
    spdx_id = models.CharField(max_length=100, blank=True, default="")
    label = models.CharField(max_length=255)
    # Conforms to the Open Definition.
    is_open = models.BooleanField(default=True)
    # No longer on the allowlist; kept because mapping sets may still reference it.
    is_deprecated = models.BooleanField(default=False)
    # Other IRIs for the license (e.g. the creativecommons.org URL), used to
    # match the license IRI given in an uploaded SSSOM file.
    see_also = models.JSONField(default=list, blank=True)

    def __str__(self):
        return self.label


# TODO: auto-creating unknown justifications
class MappingJustification(models.Model):
    """SEMAPV justification, keyed by CURIE, e.g. ``semapv:ManualMappingCuration``."""

    justification_id = models.CharField(max_length=255, primary_key=True)
    label = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")

    def __str__(self):
        return self.justification_id


class Prefix(models.Model):
    """
    The registry's CURIE prefixes: each name stands for exactly one namespace
    and each namespace has exactly one name, across every imported file.

    Term.canonical_iri is a CURIE written with these names, so it identifies
    one IRI: the same concept is one Term whatever name a file gave its
    namespace, and two files can't use one name for different namespaces.
    Seeded with the reserved prefixes (carrot, OMOP, SSSOM's built-ins...);
    the registry_import DAG adds a file's prefixes the first time a term uses
    them. Do not edit rows by hand: stored CURIEs depend on them.
    """

    prefix = models.CharField(max_length=255, primary_key=True)
    namespace = models.CharField(max_length=1000, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["prefix"]

    def __str__(self):
        return f"{self.prefix}: {self.namespace}"


class Origin(models.Model):
    """How a mapping set entered the registry (CARROT_DIRECT_PUBLISH | SSSOM_UPLOAD)."""

    CARROT_DIRECT_PUBLISH = "CARROT_DIRECT_PUBLISH"
    SSSOM_UPLOAD = "SSSOM_UPLOAD"

    id = models.CharField(max_length=64, primary_key=True)
    label = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")

    def __str__(self):
        return self.id


class Status(models.Model):
    """Lifecycle status of a mapping set (DRAFT | PUBLISHED | WITHDRAWN)."""

    DRAFT = "DRAFT"
    PUBLISHED = "PUBLISHED"
    WITHDRAWN = "WITHDRAWN"

    id = models.CharField(max_length=64, primary_key=True)
    label = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")

    class Meta:
        verbose_name_plural = "statuses"

    def __str__(self):
        return self.id


# ---------------------------------------------------------------------------
# Import tracking
# ---------------------------------------------------------------------------


class ImportJobStatus(models.TextChoices):
    PENDING = "PENDING", "Pending"
    RUNNING = "RUNNING", "Running"
    SUCCEEDED = "SUCCEEDED", "Succeeded"
    FAILED = "FAILED", "Failed"


# Version of the Carrot Mapping Registry Terms a publisher accepts, recorded
# on each publish's ImportJob. Keep in sync with REGISTRY_TERMS_VERSION in
# next-client-app/constants/mapping-registry.ts, which shows these terms at
# /registry/terms; bump both whenever the terms change.
REGISTRY_TERMS_VERSION = "2026-12-interim"


class ImportJob(models.Model):
    """Tracks one publish/import attempt into the registry."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="registry_import_jobs",
    )
    status = models.CharField(
        max_length=16,
        choices=ImportJobStatus.choices,
        default=ImportJobStatus.PENDING,
    )
    origin = models.ForeignKey(
        Origin, on_delete=models.PROTECT, related_name="import_jobs"
    )
    file_key = models.CharField(max_length=500, blank=True, default="")
    validation_issues = models.JSONField(default=list, blank=True)
    dag_run_id = models.CharField(max_length=255, blank=True, default="")
    # Shown to the submitter by the API, so it must not hold internal details.
    error_message = models.TextField(blank=True, default="")
    # A database default, as the registry_import tests insert jobs with raw SQL.
    created_at = models.DateTimeField(db_default=Now(), editable=False)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    params = models.JSONField(default=dict, blank=True)
    # Written by the registry_import DAG on success, e.g.
    # {"rows": 1200, "terms_created": 340, "warnings": 2}.
    stats = models.JSONField(default=dict, blank=True)
    # The Registry Terms the submitter accepted (REGISTRY_TERMS_VERSION) and
    # when. Blank for jobs that didn't go through a terms check.
    terms_version = models.CharField(
        max_length=32, blank=True, default="", db_default=""
    )
    terms_accepted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["status", "-started_at"]),
            models.Index(fields=["submitted_by", "-created_at"]),
        ]

    def __str__(self):
        return f"ImportJob {self.id} ({self.status})"


# ---------------------------------------------------------------------------
# Main entities
# ---------------------------------------------------------------------------


class MappingSetSeries(models.Model):
    """
    A mapping set: every version (MappingSet) sharing one SSSOM mapping_set_id
    (``set_uri``). Its id is the set's page URL, so a Carrot set_uri
    ({CARROT_MAPPING_SET_NAMESPACE}{uuid}) uses that uuid (series_id_for) and
    resolves as a link; any other set_uri gets a random one.

    The owner is whoever created the series: only they may add versions
    (registry_import's set_owner_error, services.submit_direct_publish).
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    set_uri = models.CharField(max_length=500, unique=True)
    publisher = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="registry_mapping_set_series",
    )
    # Only populated for sets published from a scan report.
    source_scan_report = models.ForeignKey(
        ScanReport,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="registry_mapping_set_series",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.set_uri


class MappingSet(models.Model):
    """One version of a mapping set (MappingSetSeries) and its mappings."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    series = models.ForeignKey(
        MappingSetSeries, on_delete=models.PROTECT, related_name="versions"
    )
    set_version = models.CharField(max_length=100)
    title = models.CharField(max_length=500)
    description = models.TextField(blank=True, default="")
    license = models.ForeignKey(
        License,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="mapping_sets",
    )
    origin = models.ForeignKey(
        Origin, on_delete=models.PROTECT, related_name="mapping_sets"
    )
    status = models.ForeignKey(
        Status,
        on_delete=models.PROTECT,
        default=Status.DRAFT,
        related_name="mapping_sets",
    )
    import_job = models.ForeignKey(
        ImportJob,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mapping_sets",
    )
    # The user who submitted the import (ImportJob.submitted_by, copied so it outlives the job).
    # Kept for provenance.
    publisher = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="registry_mapping_sets",
    )
    # Only populated when origin = CARROT_DIRECT_PUBLISH.
    source_scan_report = models.ForeignKey(
        ScanReport,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="registry_mapping_sets",
    )
    # SSSOM spec version the set conforms to (e.g. "1.0"); tells re-parsers
    # how to read the original file later.
    sssom_version = models.CharField(max_length=20, blank=True, default="")
    # SSSOM creator_id: list of CURIEs (e.g. ORCIDs) of who created the set.
    creator_ids = models.JSONField(default=list, blank=True)
    creator_labels = models.JSONField(default=list, db_default=[], blank=True)
    publication_date = models.DateField(null=True, blank=True)
    # Set-level sources, e.g. object_source = "OMOP", version = "v5.0 31-AUG-23".
    subject_source = models.CharField(max_length=500, blank=True, default="")
    subject_source_version = models.CharField(max_length=255, blank=True, default="")
    object_source = models.CharField(max_length=500, blank=True, default="")
    object_source_version = models.CharField(max_length=255, blank=True, default="")
    curie_map = models.JSONField(default=dict, blank=True)
    # Any other SSSOM set-level slot (and ext_* extension slots) not
    # promoted to a column above, keyed by SSSOM slot name.
    extra_metadata = models.JSONField(default=dict, blank=True)
    # Storage key of the original/generated SSSOM file.
    file_key = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    published_at = models.DateTimeField(null=True, blank=True)
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    withdrawn_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    # A database default too: the registry_import DAG inserts sets with raw SQL.
    withdrawal_reason = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["series", "set_version"],
                name="registry_mappingset_series_version_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=["status", "-published_at"]),
            models.Index(fields=["series", "created_at"]),
            # Trigram indexes for fuzzy search (registry/search.py).
            GinIndex(
                fields=["title"],
                opclasses=["gin_trgm_ops"],
                name="registry_set_title_trgm",
            ),
            GinIndex(
                fields=["description"],
                opclasses=["gin_trgm_ops"],
                name="registry_set_desc_trgm",
            ),
        ]

    def __str__(self):
        return f"{self.title} ({self.set_version})"


class TermKind(models.TextChoices):
    SUBJECT = "SUBJECT", "Subject"
    OBJECT = "OBJECT", "Object"


class TermLevel(models.TextChoices):
    FIELD = "FIELD", "Field"
    VALUE = "VALUE", "Value"


# set_uri base for sets published or exported from a scan report:
# {namespace}{ScanReport.uuid} (registry.services.scan_report_set_uri, which
# also gives the DAGs the mapping_set_id of SSSOM exports). Every version from
# the same scan report shares one set_uri, and the uuid keeps it unique across
# Carrot instances. The series of such a set has that uuid as its id
# (series_id_for), so the set_uri is also the set's page URL.
CARROT_MAPPING_SET_NAMESPACE = "https://carrot.ac.uk/registry/mapping-sets/"


class Term(models.Model):
    """
    A subject or object entity referenced by mappings.

    Subject terms (kind = SUBJECT) come from Carrot source data, at field or
    value level. Their canonical_iri is a dataset-independent CURIE, so the
    same field/value across datasets is one reusable term:

        field level:  carrot:{field}
        value level:  carrot:{field}/{value}

    Each segment is percent-encoded (see build_subject_curie), so ':' or '/'
    inside names cannot break parsing. The structured parts are also stored
    in the ext_* columns (exported as declared SSSOM extension slots), so
    consumers never need to parse the identifier or the label.

    Subjects imported from SSSOM files may be any source term and carry no
    ext_* data; those columns are only set for Carrot-shaped subjects.

    Object terms (kind = OBJECT) are the target OMOP concepts, e.g.
    OMOP:22298006; the ext_* columns are always blank for them.

    canonical_iri is a CURIE whose prefix is a registry Prefix, so it expands
    to exactly one IRI (see Prefix).
    """

    id = models.BigAutoField(primary_key=True)
    canonical_iri = models.CharField(max_length=1000)
    # Human-readable only; never parsed.
    label = models.TextField(blank=True, default="")
    type = models.CharField(max_length=255, blank=True, default="")
    category = models.CharField(max_length=255, blank=True, default="")
    prefix = models.CharField(max_length=255, blank=True, default="")
    kind = models.CharField(max_length=16, choices=TermKind.choices)
    # SSSOM extension slots, only for kind = SUBJECT.
    ext_term_level = models.CharField(
        max_length=16, choices=TermLevel.choices, blank=True, default=""
    )
    ext_source_field = models.CharField(max_length=255, blank=True, default="")
    # Blank unless ext_term_level = VALUE.
    ext_source_value = models.TextField(blank=True, default="")

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["canonical_iri", "kind"],
                name="registry_term_iri_kind_uniq",
            ),
            models.CheckConstraint(
                condition=(
                    # No source structure: allowed for any term. Always the
                    # case for objects (OMOP concepts), and for subjects that
                    # come from SSSOM uploads without Carrot ext_* columns.
                    models.Q(
                        ext_term_level="",
                        ext_source_field="",
                        ext_source_value="",
                    )
                    # Field-level subject terms have field, no value.
                    | models.Q(
                        kind=TermKind.SUBJECT,
                        ext_term_level=TermLevel.FIELD,
                        ext_source_value="",
                    )
                    & ~models.Q(ext_source_field="")
                    # Value-level subject terms have field + value.
                    | models.Q(
                        kind=TermKind.SUBJECT,
                        ext_term_level=TermLevel.VALUE,
                    )
                    & ~models.Q(ext_source_field="")
                    & ~models.Q(ext_source_value="")
                ),
                name="registry_term_ext_consistent",
            ),
        ]
        indexes = [
            models.Index(fields=["prefix"]),
            # Trigram indexes for fuzzy search (registry/search.py).
            GinIndex(
                fields=["label"],
                opclasses=["gin_trgm_ops"],
                name="registry_term_label_trgm",
            ),
            GinIndex(
                fields=["canonical_iri"],
                opclasses=["gin_trgm_ops"],
                name="registry_term_iri_trgm",
            ),
        ]

    def __str__(self):
        return self.canonical_iri


class PredicateModifier(models.TextChoices):
    NONE = "", "None"
    NOT = "Not", "Not"


class MappingCardinality(models.TextChoices):
    ONE_TO_ONE = "1:1", "1:1"
    ONE_TO_MANY = "1:n", "1:n"
    MANY_TO_ONE = "n:1", "n:1"
    MANY_TO_MANY = "n:n", "n:n"


class Mapping(models.Model):
    """
    A single SSSOM mapping row: subject --predicate--> object.

    A subject term with several target concepts appears on several rows
    (one per object), with mapping_cardinality = 1:n.

    predicate_modifier = "Not" negates the assertion ("subject is NOT a
    <predicate> of object"); always check it when interpreting a row.

    SSSOM slots not promoted to columns are kept in extra_metadata, keyed
    by SSSOM slot name, so nothing from an imported file is dropped.
    """

    id = models.BigAutoField(primary_key=True)
    mapping_set = models.ForeignKey(
        MappingSet, on_delete=models.CASCADE, related_name="mappings"
    )
    subject = models.ForeignKey(
        Term, on_delete=models.PROTECT, related_name="subject_mappings"
    )
    predicate = models.ForeignKey(
        Predicate, on_delete=models.PROTECT, related_name="mappings"
    )
    # Blank (not NULL) when absent, so it participates in the unique
    # constraint (NULLs are always distinct in Postgres).
    predicate_modifier = models.CharField(
        max_length=8, choices=PredicateModifier.choices, blank=True, default=""
    )
    object = models.ForeignKey(
        Term, on_delete=models.PROTECT, related_name="object_mappings"
    )
    mapping_justification = models.ForeignKey(
        MappingJustification, on_delete=models.PROTECT, related_name="mappings"
    )
    mapping_cardinality = models.CharField(
        max_length=3, choices=MappingCardinality.choices, blank=True, default=""
    )
    # 0.0 - 1.0; NULL when the source gives no confidence.
    confidence = models.FloatField(null=True, blank=True)
    # SSSOM author_id / reviewer_id: lists of CURIEs (e.g. ORCIDs).
    author_ids = models.JSONField(default=list, blank=True)
    author_labels = models.JSONField(default=list, db_default=[], blank=True)
    creator_ids = models.JSONField(default=list, db_default=[], blank=True)
    creator_labels = models.JSONField(default=list, db_default=[], blank=True)
    reviewer_ids = models.JSONField(default=list, blank=True)
    mapping_date = models.DateField(null=True, blank=True)
    comment = models.TextField(blank=True, default="")
    # Any other SSSOM mapping slot (and ext_* extension slots) not promoted
    # to a column above, keyed by SSSOM slot name.
    extra_metadata = models.JSONField(default=dict, blank=True)
    # TODO: write docs about this column as Carrot uses it to store the vocabulary ID
    other = models.CharField(max_length=255, blank=True, default="")
    mapping_source = models.CharField(
        max_length=500, blank=True, default="", db_default=""
    )
    mapping_provider = models.CharField(
        max_length=500, blank=True, default="", db_default=""
    )
    publication_date = models.DateField(null=True, blank=True)
    # The versions of the subject's and object's vocabularies this mapping was
    # made with (e.g. ICD10 "2021 Release", OMOP "v5.0 01-OCT-26).
    subject_source_version = models.CharField(
        max_length=255, blank=True, default="", db_default=""
    )
    object_source_version = models.CharField(
        max_length=255, blank=True, default="", db_default=""
    )

    class Meta:
        constraints = [
            # SSSOM allows the same subject/predicate/object on several rows
            # if they differ by justification (or negation), so both are
            # part of the assertion identity.
            models.UniqueConstraint(
                fields=[
                    "mapping_set",
                    "subject",
                    "predicate",
                    "predicate_modifier",
                    "object",
                    "mapping_justification",
                ],
                name="registry_mapping_assertion_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(confidence__isnull=True)
                | models.Q(confidence__gte=0.0, confidence__lte=1.0),
                name="registry_mapping_confidence_range",
            ),
        ]

    def __str__(self):
        return f"{self.subject_id} {self.predicate_id} {self.object_id}"
