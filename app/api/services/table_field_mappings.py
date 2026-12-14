"""
Which OMOP fields a Scan Report Table can map at table level, by its role.

Note and note_nlp records aren't built from concepts alone: their text, title,
lexical variant etc. come from source columns, and some fields are fixed for a
whole table. These are recorded as ScanReportTableFieldMappings and exported as
the v2 rules' record-level keys (see
https://carrot.ac.uk/transform/rules_v2_notes_nlp).
"""

from dataclasses import dataclass

from mapping.models import TableRole


@dataclass(frozen=True)
class FieldSpec:
    # True if the field may take a source column / a constant value
    source: bool = True
    constant: bool = True
    required: bool = False
    # True if the field may take concepts mapped from a source column's values
    values: bool = False
    # True if the field may take codes of an OMOP vocabulary from a source
    # column, for Carrot Transform to look up
    vocabulary: bool = False
    # True if several source columns can fill the field together
    multiple: bool = False
    # True if a constant must be a date
    date: bool = False
    # The longest text the field can hold in the CDM
    max_length: int | None = None

    @property
    def concept(self) -> bool:
        return False


@dataclass(frozen=True)
class ConceptFieldSpec(FieldSpec):
    """
    A *_concept_id field: a fixed concept, or (if `values`) concepts mapped from
    the values of a source column. Never a source column's raw values.
    """

    source: bool = False
    values: bool = True

    @property
    def concept(self) -> bool:
        return True


# The note_nlp field for when the NLP system ran; exported with nlp_date
NLP_DATE_FIELD = "nlp_datetime"

# The OMOP table each role's field mappings belong to, and its mappable fields.
# note_id names the source column holding a note's key: on a note table it is
# the note's own key, on a note_nlp table the key of the note it belongs to.
ROLE_OMOP_TABLE = {
    TableRole.NOTE: "note",
    TableRole.NOTE_NLP: "note_nlp",
}

ROLE_FIELDS: dict[str, dict[str, FieldSpec]] = {
    TableRole.NOTE: {
        "note_id": FieldSpec(constant=False, required=True),
        "note_text": FieldSpec(constant=False, required=True),
        "note_title": FieldSpec(max_length=250),
        "note_source_value": FieldSpec(max_length=50),
        "note_class_concept_id": ConceptFieldSpec(),
        "encoding_concept_id": ConceptFieldSpec(),
        "language_concept_id": ConceptFieldSpec(),
        # Not note_event_id: it takes the id a record is given in the CDM, which
        # isn't in the source data
    },
    TableRole.NOTE_NLP: {
        "note_id": FieldSpec(constant=False, required=True),
        # The term's concept: codes of a vocabulary (looked up by Transform),
        # or concepts mapped to a column's values. Either way it also gives
        # note_nlp_source_concept_id and the records derived from the term.
        "note_nlp_concept_id": ConceptFieldSpec(
            constant=False, vocabulary=True, required=True
        ),
        "lexical_variant": FieldSpec(constant=False, required=True, max_length=250),
        # When the NLP system ran. Not the date of the note, which is the table's
        # Date Event and goes on the records derived from the term.
        NLP_DATE_FIELD: FieldSpec(required=True, date=True),
        "snippet": FieldSpec(constant=False, max_length=250),
        "offset": FieldSpec(constant=False, max_length=50),
        "nlp_system": FieldSpec(max_length=250),
        "section_concept_id": ConceptFieldSpec(),
        # Not term_exists: it follows from the table's exclusions
        "term_temporal": FieldSpec(max_length=50),
        "term_modifiers": FieldSpec(constant=False, multiple=True, max_length=2000),
    },
}

# OMOP fields holding a note key: exported as a record_key on note tables and
# as a reference to the note table on note_nlp tables.
NOTE_KEY_FIELD = "note_id"

# The note_nlp field holding each term's concept. Mapping its column's values
# keeps the usual note_nlp behaviour: each concept gives a note_nlp record and
# records in its domain's table, rather than filling this one field.
TERM_CONCEPT_FIELD = "note_nlp_concept_id"


def allowed_fields(role: str) -> dict[str, FieldSpec]:
    return ROLE_FIELDS.get(role, {})


def export_problems(table) -> list[dict]:
    """
    What to put right on a note or note_nlp Scan Report Table, for the person
    mapping it. Empty when there's nothing, or the table has no note role.

    Each problem is {"message", "where", "blocking"}. Blocking problems keep the
    table out of the exported rules; the others are worth fixing, but don't.
    "where" says where it's fixed:

    - "table": Configure Table
    - "fields": what each column is used for, on the table's page
    - "values": the concepts on a column's values
    - "terms": which terms count as the patient's, on the table's page
    - "notes": the scan report's note table

    Mirrors the rules export (add_table_level_mappings in Airflow).
    """
    from mapping.models import MappingRule

    if table.table_role not in ROLE_OMOP_TABLE:
        return []
    is_nlp = table.table_role == TableRole.NOTE_NLP
    problems: list[dict] = []

    def add(where: str, message: str, blocking: bool = True):
        problems.append({"message": message, "where": where, "blocking": blocking})

    for setting, value in (
        ("Person ID", table.person_id_id),
        ("Date Event", table.date_event_id),
    ):
        if value is None:
            add("table", f"{setting} isn't set. Choose its column in Configure Table.")

    mappings = {
        mapping.omop_field.field: mapping
        for mapping in table.field_mappings.select_related("omop_field", "source_field")
    }
    hints = {
        NOTE_KEY_FIELD: "Choose the column holding the key of the note each term was found in."
        if is_nlp
        else "Choose the column holding each note's key.",
        TERM_CONCEPT_FIELD: "Choose the column holding each term's code.",
        "note_text": "Choose the column holding the text of each note.",
        "lexical_variant": "Choose the column holding each term as written in the note.",
        NLP_DATE_FIELD: "Choose the column holding the date the NLP system ran, or "
        "add it as a fixed value.",
    }
    for name, spec in allowed_fields(table.table_role).items():
        if spec.required and name not in mappings:
            add(
                "fields", f"No column is used for {name}. {hints.get(name, '')}".strip()
            )

    if is_nlp:
        term = mappings.get(TERM_CONCEPT_FIELD)
        if (
            term is not None
            and term.map_values
            and not MappingRule.objects.filter(
                source_field__scan_report_table=table,
                omop_field__table__table="note_nlp",
                omop_field__field=TERM_CONCEPT_FIELD,
            ).exists()
        ):
            add(
                "values",
                f"None of the values of {term.source_field.name} are mapped to "
                "concepts yet. Each term's note_nlp record, and any condition or "
                "other record derived from it, comes from the concept mapped to its "
                "value. If the column holds codes of a vocabulary such as SNOMED, "
                "have them looked up instead: change what the column is used for.",
            )
        if not terms_reviewed(table):
            add(
                "terms",
                "Domain record exclusions aren't configured. Negated, non-patient, or "
                "uncertain mentions would otherwise generate patient domain records "
                "(such as conditions). Select values to exclude, or confirm that no "
                "exclusions are needed.",
            )
        if not note_table_ready(table.scan_report_id):
            add(
                "notes",
                "This scan report has no note table that's ready to export, so these "
                "terms have no notes to belong to. Set up the note table first.",
            )

    if table.type_concept_id is None:
        add(
            "table",
            "No type concept is set, so "
            + (
                "records derived from these terms won't be marked as coming from "
                "NLP. Use 32858 (NLP)."
                if is_nlp
                else "the notes won't say where they came from. Use e.g. 32831 (EHR "
                "note)."
            ),
            blocking=False,
        )
    problems += _too_long(table)
    return problems


def terms_reviewed(table) -> bool:
    """
    Whether someone has said which of a note_nlp table's terms aren't about the
    patient (its exclusions), or that all of them are
    """
    from mapping.models import NlpLinkSettings

    return (
        table.nlp_exclusions.exists()
        or NlpLinkSettings.objects.filter(
            scan_report_table=table, all_terms_apply=True
        ).exists()
    )


def note_table_ready(scan_report_id: int) -> bool:
    """Whether a scan report has a note table that will be exported"""
    from mapping.models import ScanReportTable

    return any(
        not any(problem["blocking"] for problem in export_problems(note_table))
        for note_table in ScanReportTable.objects.filter(
            scan_report_id=scan_report_id, table_role=TableRole.NOTE
        )
    )


def left_out_note_tables(scan_report_id: int) -> str | None:
    """
    Which of a scan report's note and note_nlp tables the JSON v2 rules will
    leave out because they aren't finished, and why, or None if none. The rest
    of the rules are still exported: this is for telling the person who asked
    for them. Mirrors the export, which leaves these tables out (and, for a
    note_nlp table, the records derived from its terms).
    """
    from mapping.models import ScanReportTable

    incomplete, unreviewed, unmapped, no_notes = [], [], [], []
    for table in ScanReportTable.objects.filter(
        scan_report_id=scan_report_id, table_role__in=ROLE_OMOP_TABLE
    ).order_by("name"):
        missing = {p["where"] for p in export_problems(table) if p["blocking"]}
        if missing & {"table", "fields"}:
            incomplete.append(table.name)
        elif "terms" in missing:
            unreviewed.append(table.name)
        elif "values" in missing:
            unmapped.append(table.name)
        elif "notes" in missing:
            no_notes.append(table.name)

    reasons = [
        f"{', '.join(names)} ({why})"
        for names, why in (
            (incomplete, "some required fields are incomplete"),
            (unreviewed, "domain record exclusions aren't configured"),
            (unmapped, "no term codes are mapped to concepts yet"),
            (no_notes, "no Note table is ready for their terms"),
        )
        if names
    ]
    if not reasons:
        return None
    return (
        "These note tables are left out of the rules until they're finished: "
        + "; ".join(reasons)
        + "."
    )


def _too_long(table) -> list[dict]:
    """
    Copied columns with scanned values longer than their OMOP field can hold.
    The scan report may not have every value, so this can miss some.
    """
    from django.db.models import Max
    from django.db.models.functions import Length
    from mapping.models import ScanReportValue

    limits = {
        name: spec.max_length
        for name, spec in allowed_fields(table.table_role).items()
        if spec.max_length
    }
    copied = [
        mapping
        for mapping in table.field_mappings.select_related("omop_field", "source_field")
        if mapping.source_field_id and mapping.omop_field.field in limits
    ]
    longest = dict(
        ScanReportValue.objects.filter(
            scan_report_field__in=[mapping.source_field_id for mapping in copied]
        )
        .order_by()
        .values("scan_report_field")
        .annotate(longest=Max(Length("value")))
        .values_list("scan_report_field", "longest")
    )
    return [
        {
            "message": f"{mapping.source_field.name} has values longer than "
            f"{mapping.omop_field.field} can hold: up to "
            f"{longest[mapping.source_field_id]} characters, and the limit is "
            f"{limits[mapping.omop_field.field]}. Shorten them in the source data, or "
            "they may not load into your OMOP database.",
            "where": "fields",
            "blocking": False,
        }
        for mapping in copied
        if longest.get(mapping.source_field_id, 0) > limits[mapping.omop_field.field]
    ]
