"""
What each column of a note or note_nlp Scan Report Table is used for, and so
whether its values can be mapped to concepts.

On these tables most columns are copied into the note / note_nlp record (the
note's text, the term as written), so mapping their values to concepts makes no
sense: it would create records nobody asked for. A column only takes concepts if

- its values fill a concept field (e.g. note_type -> note_class_concept_id),
- it holds a note_nlp table's terms (note_nlp_concept_id), or
- it's a note table's column marked `map_to_concepts`, which then behaves as on
  a standard table.

Every other column is locked: no concepts can be added to it, and any it has
(e.g. from before the table had its role) are kept but give no mapping rules.
Tables with other roles have no locked columns. Auto-mapping applies the same
rule in SQL: see locked_columns_query in Airflow's libs/queries.py.
"""

from typing import Callable

from django.db import transaction
from django.db.models import Count, Q
from mapping.models import (
    ScanReportField,
    ScanReportTable,
    ScanReportValue,
    TableRole,
)

from services.table_field_mappings import ROLE_OMOP_TABLE

# What a `map_to_concepts` column's concepts are for, in concept_columns()
DOMAIN_RECORDS = "domain records"


class AutoMappingRunning(Exception):
    """Rules can't be rebuilt while auto-mapping is writing them"""


def has_column_uses(table: ScanReportTable) -> bool:
    return table.table_role in ROLE_OMOP_TABLE


def concept_columns(table: ScanReportTable) -> dict[int, str]:
    """
    The columns of a note / note_nlp table that take concepts, by field id, and
    what for: the OMOP field they fill, or DOMAIN_RECORDS.
    """
    columns: dict[int, str] = {}
    if table.table_role == TableRole.NOTE:
        marked = ScanReportField.objects.filter(
            scan_report_table=table, map_to_concepts=True
        )
        columns = dict.fromkeys(marked.values_list("id", flat=True), DOMAIN_RECORDS)
    columns.update(
        table.field_mappings.filter(
            Q(map_values=True) | Q(vocabulary_id__isnull=False),
            source_field__isnull=False,
        ).values_list("source_field_id", "omop_field__field")
    )
    for setting in (table.person_id_id, table.date_event_id):
        columns.pop(setting, None)
    return columns


def is_locked(source_field: ScanReportField, table: ScanReportTable) -> bool:
    """True if a column can't have concepts, because of its table's role"""
    return has_column_uses(table) and source_field.id not in concept_columns(table)


def locked_message(source_field: ScanReportField, table: ScanReportTable) -> str:
    """Why a locked column's values can't be mapped, and what to do about it"""
    if source_field.id in (table.person_id_id, table.date_event_id):
        setting = "Person ID" if source_field.id == table.person_id_id else "Date Event"
        return (
            f"'{source_field.name}' is this table's {setting}, so its values aren't "
            "mapped to concepts."
        )
    copied_to = list(
        table.field_mappings.filter(source_field=source_field)
        .order_by("omop_field__field")
        .values_list("omop_field__field", flat=True)
    )
    reason = f"is copied to {', '.join(copied_to)}" if copied_to else "isn't used"
    return (
        f"'{source_field.name}' {reason}, so its values aren't mapped to concepts. "
        "To map them, change what the column is used for on the table's page."
    )


def value_mapping_conflict(
    source_field: ScanReportField, omop_field: str
) -> str | None:
    """
    Why a column can't yet fill a concept field (e.g. note_class_concept_id)
    from its values, or None if it can. Each value fills the field with one
    concept, so concepts on the whole column, or a second concept on a value,
    would be kept but give no rules: the person mapping the table removes them
    first. Not for a note_nlp table's term column, which keeps the usual rules.
    """
    from django.contrib.contenttypes.models import ContentType
    from mapping.models import ScanReportConcept

    on_column = ScanReportConcept.objects.filter(
        content_type=ContentType.objects.get_for_model(ScanReportField),
        object_id=source_field.id,
    ).count()
    if on_column:
        concepts = "a concept" if on_column == 1 else f"{on_column} concepts"
        them = "it" if on_column == 1 else "them"
        return (
            f"'{source_field.name}' has {concepts} mapped to the whole column. Each of "
            f"its values takes its own concept to fill {omop_field}, so remove {them} "
            "from the column first."
        )

    crowded = list(
        ScanReportValue.objects.filter(scan_report_field=source_field)
        .annotate(concept_count=Count("concepts"))
        .filter(concept_count__gt=1)
        .order_by("value")
        .values_list("value", flat=True)
    )
    if crowded:
        shown = ", ".join(f"'{value}'" for value in crowded[:5])
        if len(crowded) > 5:
            shown += f" and {len(crowded) - 5} more"
        has = "has" if len(crowded) == 1 else "have"
        return (
            f"Each value of '{source_field.name}' fills {omop_field} with one concept, "
            f"but {shown} {has} more than one. Remove the extra concepts first."
        )
    return None


def change_uses(table: ScanReportTable, change: Callable[[], None]) -> None:
    """
    Make a change to a table's field mappings or `map_to_concepts` columns, and
    rebuild the mapping rules of the columns whose concepts are now for something
    else. Auto-mapping also writes those rules, so such a change is refused while
    it runs (AutoMappingRunning); other changes don't touch rules.
    """
    from jobs.models import Job

    from services.rules import refresh_field_rules

    with transaction.atomic():
        # One change at a time, so each sees the last one's uses
        ScanReportTable.objects.select_for_update(of=("self",)).get(pk=table.pk)
        before = concept_columns(table)
        change()
        after = concept_columns(table)
        changed = [
            field_id
            for field_id in before.keys() | after.keys()
            if before.get(field_id) != after.get(field_id)
        ]
        if not changed:
            return
        if Job.objects.filter(
            scan_report_table=table, status__value="IN_PROGRESS"
        ).exists():
            raise AutoMappingRunning
        for field in ScanReportField.objects.filter(id__in=changed):
            refresh_field_rules(field)


def describe_columns(table: ScanReportTable) -> list[dict]:
    """
    Each column of a note / note_nlp table, for the table's page: whether it's a
    table setting, whether it takes concepts, and how many of its values (and,
    for `field_concepts`, the column itself) have them. Which OMOP fields it's
    used for is in the table's field mappings.
    """
    takes_concepts = concept_columns(table)
    fields = list(
        ScanReportField.objects.filter(scan_report_table=table)
        .annotate(field_concepts=Count("concepts"))
        .order_by("id")
    )
    values = ScanReportValue.objects.filter(
        scan_report_field__scan_report_table=table
    ).order_by()
    mapped = dict(
        values.filter(concepts__isnull=False)
        .values("scan_report_field")
        .annotate(count=Count("id", distinct=True))
        .values_list("scan_report_field", "count")
    )
    totals = dict(
        values.filter(scan_report_field__in=list(takes_concepts))
        .values("scan_report_field")
        .annotate(count=Count("id"))
        .values_list("scan_report_field", "count")
    )
    settings = {table.person_id_id: "person_id", table.date_event_id: "date_event"}
    return [
        {
            "id": field.id,
            "name": field.name,
            "setting": settings.get(field.id),
            "map_to_concepts": field.map_to_concepts,
            "takes_concepts": field.id in takes_concepts,
            "values_total": totals.get(field.id, 0),
            "values_mapped": mapped.get(field.id, 0),
            "field_concepts": field.field_concepts,
        }
        for field in fields
    ]
