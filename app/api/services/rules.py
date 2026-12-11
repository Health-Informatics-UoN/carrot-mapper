from functools import lru_cache
from typing import List, Optional

from data.models import Concept
from django.db import transaction
from mapping.models import (
    MappingRule,
    OmopField,
    OmopTable,
    ScanReport,
    ScanReportConcept,
    ScanReportField,
    ScanReportTable,
    ScanReportTableFieldMapping,
    ScanReportValue,
    TableRole,
)

from services.column_uses import is_locked
from services.table_field_mappings import TERM_CONCEPT_FIELD

# OMOP's standard concept_id for "No matching concept". Its domain (Metadata)
# has no destination table, so it should never generate a MappingRule - it's
# a review marker ("this field was looked at and deliberately left unmapped"),
# not an instruction for Carrot Transform.
NO_MATCHING_CONCEPT_ID = 0

# Domains that map to the OMOP Person table (see _find_destination_table below).
# A field/value must never carry more than one concept from this set, since each
# one independently generates a person_id + date_event rule pair - more than one
# would produce multiple Person records for what must be a single, unique person.
PERSON_DOMAINS = {"gender", "race", "ethnicity"}

# The OMOP tables a concept's domain can give records in (see
# _find_destination_table). Note and note_nlp records aren't found from a
# concept's domain: they come from the table's role and field mappings, so
# neither table is listed here or in m_date_field_mapper.
m_allowed_tables = [
    "person",
    "measurement",
    "condition_occurrence",
    "observation",
    "drug_exposure",
    "procedure_occurrence",
    "device_exposure",
    "specimen",
    "death",
]

# look up of date-events in all the allowed (destination) tables
m_date_field_mapper = {
    "person": ["birth_datetime"],
    "condition_occurrence": ["condition_start_datetime", "condition_end_datetime"],
    "measurement": ["measurement_datetime"],
    "observation": ["observation_datetime"],
    "drug_exposure": ["drug_exposure_start_datetime", "drug_exposure_end_datetime"],
    "procedure_occurrence": ["procedure_datetime"],
    "device_exposure": [
        "device_exposure_start_datetime",
        "device_exposure_end_datetime",
    ],
    "specimen": ["specimen_datetime"],
    "death": ["death_datetime"],
}

# Fields of a note_nlp record that come from each concept mapped on a note_nlp
# table. The rest of the record comes from the table's field mappings.
NOTE_NLP_CONCEPT_FIELDS = ["note_nlp_concept_id", "note_nlp_source_concept_id"]


def delete_mapping_rules(table_id: int) -> None:
    """
    Delete existing mapping rules related to a Scan Report Table.

    Args:
        - table_id (int): The Id of the ScanReportTable to delete the rules for.

    Returns:
        - None
    """
    rules = MappingRule.objects.all().filter(source_field__scan_report_table=table_id)
    rules.delete()


def find_existing_concepts(
    table_id: int, page: int | None, page_size: int | None
) -> List[ScanReportConcept]:
    """
    Get ScanReportConcepts associated to a table with prefetched related data.

    Args:
        - table_id (int): Id of the ScanReportTable to filter by.
        - page (int | None): Page to get
        - page_size (int | None): Page size to get

    Returns:
        - A list of ScanReportConcept objects with prefetched related data
    """
    if page is not None and page_size is not None:
        offset = page * page_size
        limit = offset + page_size
    else:
        offset = None
        limit = None

    # Find values with concepts and prefetch related data
    values = (
        ScanReportValue.objects.filter(
            scan_report_field__scan_report_table=table_id, concepts__isnull=False
        )
        .select_related(
            "scan_report_field",
            "scan_report_field__scan_report_table",
            "scan_report_field__scan_report_table__scan_report",
        )
        .prefetch_related("concepts", "concepts__concept")
        .distinct()
        .order_by("id")
    )

    # Find fields with concepts and prefetch related data
    fields = (
        ScanReportField.objects.filter(
            scan_report_table=table_id, concepts__isnull=False
        )
        .select_related("scan_report_table", "scan_report_table__scan_report")
        .prefetch_related("concepts", "concepts__concept")
        .distinct()
        .order_by("id")
    )

    if offset is not None and limit is not None:
        values = values[offset:limit]
        fields = fields[offset:limit]

    # retrieve all value concepts
    all_concepts = [concept for obj in values for concept in obj.concepts.all()]
    # retrieve all field concepts
    all_concepts += [concept for obj in fields for concept in obj.concepts.all()]
    return all_concepts


def find_existing_concepts_count(table_id: int) -> int:
    """
    Get the count of ScanReportConcepts associated with a table.

    Args:
        - table_id (int): Id of the ScanReportTable to filter by.

    Returns:
        - The count of ScanReportConcepts attached to the Table Id.
    """
    # Count the number of ScanReportConcepts associated with the table_id
    concept_count = (
        ScanReportValue.objects.filter(
            scan_report_field__scan_report_table=table_id, concepts__isnull=False
        )
        .distinct()
        .count()
    )

    # Count the number of ScanReportConcepts associated with the table_id's fields
    concept_count += (
        ScanReportField.objects.filter(
            scan_report_table=table_id, concepts__isnull=False
        )
        .distinct()
        .count()
    )

    return concept_count


def scan_report_has_person_mapping(scan_report: ScanReport) -> bool:
    """
    Check whether a ScanReport has at least one MappingRule targeting the
    OMOP Person table.

    Args:
        - scan_report (ScanReport): The ScanReport to check.

    Returns:
        - True if a MappingRule exists whose destination field belongs to
          the "person" OmopTable, False otherwise.
    """
    return MappingRule.objects.filter(
        scan_report=scan_report, omop_field__table__table="person"
    ).exists()


def _validate_person_id_and_date(source_table: ScanReportTable):
    """
    Check that the person_id and date_event is set on the table

    Args:
        source_table (ScanReportTable): The ScanReportTable to validate

    Returns:
        bool: True if both person_id and date_event are both set on the Table.
    """
    person_id_source_field = source_table.person_id

    if person_id_source_field is None:
        return False

    date_event_source_field = source_table.date_event
    return date_event_source_field is not None


@lru_cache(maxsize=None)
def _get_omop_field(destination_field: str, destination_table: Optional[str] = None):
    """
    Get the destination_field object, given a field name, and/or the table.

    OmopField/OmopTable are static OMOP CDM schema metadata that doesn't change at
    runtime, so results are cached in-process for the life of the worker to avoid
    repeated DB round trips (this function is called several times per mapping-rule
    save).

    Args:
      - destination_field (str) : the name of the destination field
      - [optional] destination_table (str) : the name of destination table, if known

    Returns:
      - OmopField : the destination field object
    """

    # if we haven't specified the table name
    if destination_table is None:
        # look up the field from the "allowed_tables"
        omop_field = OmopField.objects.filter(field=destination_field)

        if len(omop_field) > 1:
            return omop_field.filter(table__table__in=m_allowed_tables)[0]
        elif len(omop_field) == 0:
            return None
        else:
            return omop_field[0]

    else:
        # otherwise, if we know which table the field is in, use this to find the field
        omop_field = OmopField.objects.filter(table__table=destination_table).get(
            field=destination_field
        )
    return omop_field


def _get_person_id_rule(
    scan_report: ScanReport,
    scan_report_concept: ScanReportConcept,
    source_table: ScanReportTable,
    destination_table: OmopTable,
) -> MappingRule:
    """
    Get the rule for person_id, given

    Args:
        - scan_report (ScanReport):
        - scan_report_concept (ScanReportConcept):
        - source_table (ScanReportTable):
        - destination_table (OmopTable):

    Returns:
        - MappingRule for the person_id
    """
    # look up what source_field for this table contains the person id
    person_id_source_field = source_table.person_id

    # get the associated OmopField Object (aka destination_table::person_id)
    person_id_omop_field = _get_omop_field("person_id", destination_table.table)

    # create a new 1-1 rule
    rule_domain_person_id, created = MappingRule.objects.update_or_create(
        scan_report=scan_report,
        omop_field=person_id_omop_field,
        source_field=person_id_source_field,
        concept=scan_report_concept,
        approved=True,
    )
    # return the rule mapping
    return rule_domain_person_id


def _get_date_rules(
    scan_report: ScanReport,
    scan_report_concept: ScanReportConcept,
    source_table: ScanReportTable,
    destination_table: OmopTable,
):
    """
    Get date rules for mapping between source and destination tables.

    Args:
        - scan_report: The ScanReport object.
        - scan_report_concept: The ScanReportConcept object.
        - source_table: The ScanReportTable object.
        - destination_table: The OmopTable object.

    Returns:
        - List of MappingRule representing the date rules.
    """

    date_event_source_field = source_table.date_event

    date_omop_fields = m_date_field_mapper[destination_table.table]
    # loop over all returned
    # most will return just one date event
    # in the case of condition_occurrence, it returns start and end
    date_rules = []
    for date_omop_field in date_omop_fields:
        # get the actual omop field object
        date_event_omop_field = _get_omop_field(
            date_omop_field, destination_table.table
        )

        # create a new 1-1 rule
        rule_domain_date_event, created = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=date_event_omop_field,
            source_field=date_event_source_field,
            concept=scan_report_concept,
            approved=True,
        )

        date_rules.append(rule_domain_date_event)

    return date_rules


def value_mapped_field(
    source_field: ScanReportField,
) -> Optional[ScanReportTableFieldMapping]:
    """
    The field mapping whose concepts come from this source field's values, if
    any (e.g. a note table's note_type column filling note_class_concept_id).

    Not a note_nlp table's term column (note_nlp_concept_id): its concepts keep
    giving note_nlp records and records in their domain's table.
    """
    return (
        ScanReportTableFieldMapping.objects.filter(
            source_field=source_field,
            map_values=True,
            scan_report_table__table_role__in=[TableRole.NOTE, TableRole.NOTE_NLP],
        )
        .exclude(omop_field__field=TERM_CONCEPT_FIELD)
        .select_related("omop_field")
        .first()
    )


def concepts_on_field(source_field: ScanReportField):
    """The ScanReportConcepts on a source field and on its values"""
    from django.contrib.contenttypes.models import ContentType
    from django.db.models import Q

    value_ids = ScanReportValue.objects.filter(scan_report_field=source_field).values(
        "id"
    )
    return ScanReportConcept.objects.filter(
        Q(
            content_type=ContentType.objects.get_for_model(ScanReportField),
            object_id=source_field.id,
        )
        | Q(
            content_type=ContentType.objects.get_for_model(ScanReportValue),
            object_id__in=value_ids,
        )
    ).select_related("concept")


def refresh_field_rules(source_field: ScanReportField) -> None:
    """
    Rebuild the mapping rules of every concept on a source field and its values,
    e.g. after the field starts or stops filling a note field from its values,
    which changes what rules its concepts give.
    """
    with transaction.atomic():
        concepts = list(concepts_on_field(source_field))
        MappingRule.objects.filter(concept__in=concepts).delete()
        for scan_report_concept in concepts:
            save_mapping_rules(scan_report_concept, source_field=source_field)


def _get_note_nlp_rules(
    scan_report: ScanReport,
    scan_report_concept: ScanReportConcept,
    source_field: ScanReportField,
) -> List[MappingRule]:
    """
    Rules that make a note_nlp record for a concept on a note_nlp table: its
    concept fields, from the field the concept is mapped on. Its other fields,
    including the date the NLP system ran, come from the table's field mappings.
    """
    rules = []
    for concept_field in NOTE_NLP_CONCEPT_FIELDS:
        rule, _ = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=_get_omop_field(concept_field, "note_nlp"),
            source_field=source_field,
            concept=scan_report_concept,
            approved=True,
        )
        rules.append(rule)
    return rules


def _find_destination_table(
    concept: Concept, table: ScanReportTable
) -> Optional[OmopTable]:
    """
    Get the destination table for a given Concept

    Args:
        - concept (ScanReportConcept): The Concept to get the table for.

    Returns:
        - destination_table (OmopTable): The destination table for the concept.
    """
    domain = concept.domain_id.lower()
    # get the omop field for the source_concept_id for this domain

    # For death tables (not gender, race, ethnicity) use cause_source_concept_id
    if table.table_role == TableRole.DEATH and domain not in PERSON_DOMAINS:
        omop_field = _get_omop_field("cause_source_concept_id", "death")
    elif domain == "meas value":
        omop_field = _get_omop_field("value_as_concept_id", "measurement")
    # if the domain is "specimen" or "spec anatomic site" then point directly to one field in the table "specimen"
    elif domain == "specimen" or domain == "spec anatomic site":
        omop_field = _get_omop_field("specimen_concept_id", "specimen")
    else:
        omop_field = _get_omop_field(f"{domain}_source_concept_id")

    if omop_field is None:
        return None
    # start looking up what table we're looking at
    destination_table = omop_field.table

    if destination_table.table not in m_allowed_tables:
        return None
    return destination_table


def save_mapping_rules(
    scan_report_concept: ScanReportConcept,
    destination_table: Optional[OmopTable] = None,
    source_field: Optional[ScanReportField] = None,
    source_table: Optional[ScanReportTable] = None,
) -> List[MappingRule]:
    """
    Save mapping rules from a given ScanReportConcept.

    Args:
        - concept (ScanReportConcept) : object containing the Concept and Link to source_value
        - [optional] destination_table (OmopTable) : the destination table, if already
          computed by the caller (e.g. because it validated the concept against the
          table beforehand) - avoids recomputing it here.
        - [optional] source_field / source_table (ScanReportField / ScanReportTable) : the
          source field/table, if already fetched by the caller - avoids re-fetching them
          here via the concept's GenericForeignKey (and, since a freshly-fetched
          ScanReportTable doesn't share the caller's instance cache, re-running the
          person_id/date_event lookups that the caller likely already did).

    Returns:
        - Tuple[bool, List[MappingRule]]: A tuple containing a boolean indicating if the rule has been saved and the list of rules to be created.
    """
    if source_field is None:
        content_object = scan_report_concept.content_object
        if isinstance(content_object, ScanReportValue):
            source_field = content_object.scan_report_field
        else:
            source_field = content_object

    if source_table is None:
        source_table = source_field.scan_report_table

    scan_report = source_table.scan_report
    concept = scan_report_concept.concept

    if concept.concept_id == NO_MATCHING_CONCEPT_ID:
        return []

    # A note / note_nlp table's concepts only count on columns used for them
    if is_locked(source_field, source_table):
        return []

    # Values of a column whose concepts fill one field of a note / note_nlp
    # record (e.g. note_type -> note_class_concept_id) give a rule for that
    # field only, not records in the concept's domain table.
    value_field = value_mapped_field(source_field)
    if value_field is not None:
        from django.contrib.contenttypes.models import ContentType

        value_type = ContentType.objects.get_for_model(ScanReportValue)
        if scan_report_concept.content_type_id != value_type.id:
            return []  # only its values are mapped
        rule, _ = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=value_field.omop_field,
            source_field=source_field,
            concept=scan_report_concept,
            approved=True,
        )
        return [rule]

    type_column = source_field.type_column.lower()
    # A term's code isn't a result, so it isn't copied to value_as_number / _string
    holds_results = source_table.table_role != TableRole.NOTE_NLP
    domain = concept.domain_id.lower()

    # Convert "spec anatomic site" to "anatomic_site" to match the name in OMOP CDM
    if domain == "spec anatomic site":
        domain = "anatomic_site"

    # check whether the person_id and date events for this table are valid
    # if not, we dont want to create any rules for this concept
    if not _validate_person_id_and_date(source_table):
        return []

    # On a note_nlp table every concept also becomes a note_nlp record, whether
    # or not its domain has a destination table of its own
    rules = []
    if source_table.table_role == TableRole.NOTE_NLP:
        rules += _get_note_nlp_rules(scan_report, scan_report_concept, source_field)

    # start looking up what table we're looking at, unless the caller already did
    if destination_table is None:
        destination_table = _find_destination_table(concept, source_table)
    if destination_table is None:
        return rules

    person_id_rule = _get_person_id_rule(
        scan_report, scan_report_concept, source_table, destination_table
    )
    rules.append(person_id_rule)

    date_rules = _get_date_rules(
        scan_report, scan_report_concept, source_table, destination_table
    )
    rules += date_rules

    # Convert domain of concepts added to Death table to "CAUSE", in order to facilitate the get OMOP field process
    if source_table.table_role == TableRole.DEATH and domain not in PERSON_DOMAINS:
        domain = "cause"

    # In case of domain = "meas value", this rule will not be generated.
    # And because of the conversion of domain in the line after "rules.append(rule_domain_value_as_concept_id)", this block needs to be upfront
    if domain == "measurement" and holds_results:
        # create/update a model for the domain value_as_number
        rule_domain_value_as_number, created = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=_get_omop_field("value_as_number", "measurement"),
            source_field=source_field,
            concept=scan_report_concept,
            approved=True,
        )
        rules.append(rule_domain_value_as_number)

    if domain == "meas value":
        # create/update a model for the field value_as_concept_id in measurement table
        rule_domain_value_as_concept_id, created = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=_get_omop_field("value_as_concept_id", "measurement"),
            source_field=source_field,
            concept=scan_report_concept,
            approved=True,
        )
        rules.append(rule_domain_value_as_concept_id)
        # Then convert to Measument domain helping the process of finding OMOP fields below
        domain = "measurement"

    # create/update a model for the domain source_concept_id
    #  - for this destination_field and source_field
    #  - do_term_mapping is set to true:
    #    - all term mapping rules associated need to be applied
    if domain != "anatomic_site" and domain != "specimen":
        rule_domain_source_concept_id, created = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=_get_omop_field(f"{domain}_source_concept_id"),
            source_field=source_field,
            concept=scan_report_concept,
            approved=True,
        )
        rules.append(rule_domain_source_concept_id)

    # create/update a model for the domain concept_id
    #  - for this destination_field and source_field
    #  - do_term_mapping is set to true:
    #    - all term mapping rules associated need to be applied
    rule_domain_concept_id, created = MappingRule.objects.update_or_create(
        scan_report=scan_report,
        omop_field=_get_omop_field(f"{domain}_concept_id"),
        source_field=source_field,
        concept=scan_report_concept,
        approved=True,
    )
    rules.append(rule_domain_concept_id)

    # create/update a model for the domain source_value
    #  - for this destination_field and source_field
    #  - do_term_mapping is set to false
    rule_domain_source_value, created = MappingRule.objects.update_or_create(
        scan_report=scan_report,
        omop_field=_get_omop_field(f"{domain}_source_value"),
        source_field=source_field,
        concept=scan_report_concept,
        approved=True,
    )
    # add this new concept mapping
    # - the concept wont be used, because  do_term_mapping=False
    # - but we need to preserve the link,
    #   so when all associated concepts are deleted, the rule is deleted
    rules.append(rule_domain_source_value)

    # When the concept has the domain "Observation", one more mapping rule to the OMOP field
    # "value_as_number"/"value_as_string" will be added based on the field's datatype
    if (
        holds_results
        and domain == "observation"
        and (
            type_column == "int"
            or type_column == "real"
            or type_column == "float"
            or type_column == "tinyint"
            or type_column == "smallint"
            or type_column == "bigint"
        )
    ):
        # create/update a model for the domain value_as_number
        #  - for this destination_field and source_field
        #  - do_term_mapping is set to false
        rule_domain_value_as_number, created = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=_get_omop_field("value_as_number", "observation"),
            source_field=source_field,
            concept=scan_report_concept,
            approved=True,
        )
        rules.append(rule_domain_value_as_number)

    if (
        holds_results
        and domain == "observation"
        and (type_column == "varchar" or type_column == "nvarchar")
    ):
        # create/update a model for the domain value_as_string
        rule_domain_value_as_string, created = MappingRule.objects.update_or_create(
            scan_report=scan_report,
            omop_field=_get_omop_field("value_as_string", "observation"),
            source_field=source_field,
            concept=scan_report_concept,
            approved=True,
        )
        rules.append(rule_domain_value_as_string)

    return rules


@transaction.atomic
def refresh_mapping_rules(table_id: int, page: int, page_size: int) -> None:
    """
    Refreshes the Mapping Rules for a given Scan Report Table.
    Optimized version using prefetching and database transactions.

    Args:
        - table_id (int): The Id of the table to refresh the rules for.
        - page (int): The page number to process.
        - page_size (int): The page size.

    Returns:
        - None
    """
    # Get concepts with prefetched related data
    concepts = find_existing_concepts(table_id, page, page_size)

    rules_to_create = []

    # Process each concept - but now within a transaction
    for concept in concepts:
        rules = save_mapping_rules(concept)
        if rules:
            rules_to_create.extend(rules)
    # Bulk create rules
    if rules_to_create:
        MappingRule.objects.bulk_create(rules_to_create, ignore_conflicts=True)
