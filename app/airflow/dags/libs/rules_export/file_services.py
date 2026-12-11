import logging
from contextlib import closing
from datetime import UTC, date, datetime
from io import BytesIO
from typing import Any

from libs.db import pg_hook
from libs.enums import JobStageType, StageStatusType
from libs.rules_export.field_vocabularies import add_source_vocabularies
from libs.rules_export.formats import (
    DERIVED_TABLE_DOMAINS,
    rules_to_csv,
    rules_to_json_v1,
    rules_to_json_v2,
    without_note_records,
)
from libs.rules_export.sssom import write_sssom_tsv
from libs.utils import update_job_status


def _fetch_rows(query: str, scan_report_id: int) -> list[dict[str, Any]]:
    """
    Run a query for a scan report and return its rows as plain dicts
    (column name -> value, NULL -> None), without building a DataFrame.
    """
    with closing(pg_hook.get_conn()) as conn, conn.cursor() as cursor:
        cursor.execute(query, {"scan_report_id": scan_report_id})
        columns = [column[0] for column in cursor.description]
        return [dict(zip(columns, row)) for row in cursor.fetchall()]


def _to_bytes(text: str) -> BytesIO:
    file = BytesIO(text.encode("utf-8"))
    file.seek(0)
    return file


def build_rules_csv(scan_report_id: int) -> BytesIO:
    """
    Builds the rules in CSV format.

    Args:
        - scan_report_id: int, the id of the scan report

    Returns:
        - BytesIO, the rules in CSV format
    """
    try:
        #  Update the temp table with the concept information (only for CSV file generation)
        update_temp_rules_table_query = """
            UPDATE temp_rules_export_%(scan_report_id)s_csv AS temp_rules
            SET domain = omop_concept.domain_id,
                standard_concept = omop_concept.standard_concept,
                concept_class = omop_concept.concept_class_id,
                vocabulary = omop_concept.vocabulary_id,
                valid_start_date = omop_concept.valid_start_date,
                valid_end_date = omop_concept.valid_end_date
            FROM omop.concept AS omop_concept
            WHERE temp_rules.concept_id = omop_concept.concept_id;
        """
        pg_hook.run(
            update_temp_rules_table_query, parameters={"scan_report_id": scan_report_id}
        )
        rules = _fetch_rows(
            "SELECT * FROM temp_rules_export_%(scan_report_id)s_csv ORDER BY sr_concept_id;",
            scan_report_id,
        )
        # Validity of each concept is checked against today's date
        return _to_bytes(rules_to_csv(rules, today=date.today()))
    except Exception as e:
        logging.error(f"Error building rules CSV: {e!s}")
        update_job_status(
            scan_report=scan_report_id,
            stage=JobStageType.DOWNLOAD_RULES,
            status=StageStatusType.FAILED,
            details=f"Error building rules CSV for scan report {scan_report_id}: {e!s}",
        )
        raise e


def build_rules_json(scan_report_name: str, scan_report_id: int) -> BytesIO:
    """
    Builds the rules in JSON format.

    Args:
        - scan_report_name: str, the name of the scan report
        - scan_report_id: int, the id of the scan report

    Returns:
        - BytesIO, the rules in JSON format
    """
    try:
        metadata = {
            "date_created": datetime.now(UTC).isoformat(),
            "dataset": scan_report_name,
        }
        rules = _fetch_rows(
            "SELECT * FROM temp_rules_export_%(scan_report_id)s_json ORDER BY sr_concept_id;",
            scan_report_id,
        )
        note_nlp_tables = _fetch_rows(
            """
            SELECT name FROM mapping_scanreporttable
            WHERE scan_report_id = %(scan_report_id)s AND table_role = 'note_nlp';
            """,
            scan_report_id,
        )
        rules = without_note_records(rules, [row["name"] for row in note_nlp_tables])
        return _to_bytes(rules_to_json_v1(rules, metadata))
    except Exception as e:
        logging.error(f"Error building rules JSON: {e!s}")
        update_job_status(
            scan_report=scan_report_id,
            stage=JobStageType.DOWNLOAD_RULES,
            status=StageStatusType.FAILED,
            details=f"Error building rules JSON for scan report {scan_report_id}: {e!s}",
        )
        raise e


def _fetch_table_level_mappings(
    scan_report_id: int,
) -> tuple[
    list[dict[str, Any]],
    list[dict[str, Any]],
    dict[str, str],
    list[dict[str, Any]],
    dict[str, int],
]:
    """
    A scan report's tables (role, type concept, person and date fields, NLP
    link concepts), their table-level field mappings, each OMOP table's
    *_type_concept_id field, the note_nlp tables' exclusions, and the domain
    concept ids of the tables NLP records can be derived into, for the note /
    note_nlp and type concept parts of the JSON v2 rules.
    """
    tables = _fetch_rows(
        """
        SELECT
            sr_table.name AS source_table,
            sr_table.table_role,
            sr_table.type_concept_id,
            person_field.name AS person_field,
            date_field.name AS date_field,
            nlp_link.source_domain_concept_id,
            nlp_link.relationship_concept_id,
            nlp_link.reverse_relationship_concept_id,
            COALESCE(nlp_link.all_terms_apply, FALSE) AS all_terms_apply
        FROM mapping_scanreporttable AS sr_table
        LEFT JOIN mapping_scanreportfield AS person_field ON person_field.id = sr_table.person_id_id
        LEFT JOIN mapping_scanreportfield AS date_field ON date_field.id = sr_table.date_event_id
        LEFT JOIN mapping_nlplinksettings AS nlp_link ON nlp_link.scan_report_table_id = sr_table.id
        WHERE sr_table.scan_report_id = %(scan_report_id)s
        ORDER BY sr_table.id;
        """,
        scan_report_id,
    )
    field_mappings = _fetch_rows(
        """
        SELECT
            sr_table.name AS source_table,
            omop_field.field AS omop_field,
            sr_field.name AS source_field,
            mapping.constant_value,
            mapping.map_values,
            mapping.vocabulary_id
        FROM mapping_scanreporttablefieldmapping AS mapping
        JOIN mapping_scanreporttable AS sr_table ON sr_table.id = mapping.scan_report_table_id
        JOIN mapping_omopfield AS omop_field ON omop_field.id = mapping.omop_field_id
        LEFT JOIN mapping_scanreportfield AS sr_field ON sr_field.id = mapping.source_field_id
        WHERE sr_table.scan_report_id = %(scan_report_id)s
        ORDER BY mapping.id;
        """,
        scan_report_id,
    )
    type_fields = _fetch_rows(
        """
        SELECT omop_table.table AS dest_table, omop_field.field
        FROM mapping_omopfield AS omop_field
        JOIN mapping_omoptable AS omop_table ON omop_table.id = omop_field.table_id
        WHERE RIGHT(omop_field.field, 16) = '_type_concept_id';
        """,
        scan_report_id,
    )
    nlp_exclusions = _fetch_rows(
        """
        SELECT
            sr_table.name AS source_table,
            sr_field.name AS source_field,
            exclusion.excluded_values
        FROM mapping_nlpderivedrecordexclusion AS exclusion
        JOIN mapping_scanreporttable AS sr_table ON sr_table.id = exclusion.scan_report_table_id
        JOIN mapping_scanreportfield AS sr_field ON sr_field.id = exclusion.source_field_id
        WHERE sr_table.scan_report_id = %(scan_report_id)s
        ORDER BY exclusion.id;
        """,
        scan_report_id,
    )
    domains = _fetch_rows(
        """
        SELECT domain_id, domain_concept_id
        FROM omop.domain
        WHERE domain_id IN ("""
        + ", ".join(f"'{domain}'" for domain in DERIVED_TABLE_DOMAINS.values())
        + """);
        """,
        scan_report_id,
    )
    concept_by_domain = {row["domain_id"]: row["domain_concept_id"] for row in domains}
    domain_concepts = {
        table: concept_by_domain[domain]
        for table, domain in DERIVED_TABLE_DOMAINS.items()
        if domain in concept_by_domain
    }
    return (
        tables,
        field_mappings,
        {row["dest_table"]: row["field"] for row in type_fields},
        nlp_exclusions,
        domain_concepts,
    )


def build_rules_json_v2(scan_report_name: str, scan_report_id: int) -> BytesIO:
    """
    Builds the rules in JSON v2 format.

    Args:
        - scan_report_name: str, the name of the scan report
        - scan_report_id: int, the id of the scan report

    Returns:
        - BytesIO, the rules in JSON v2 format
    """
    try:
        metadata = {
            "date_created": datetime.now(UTC).isoformat(),
            "dataset": scan_report_name,
        }
        rules = _fetch_rows(
            "SELECT * FROM temp_rules_export_%(scan_report_id)s_json ORDER BY dest_table, source_table, source_field;",
            scan_report_id,
        )
        tables, field_mappings, type_fields, nlp_exclusions, domain_concepts = (
            _fetch_table_level_mappings(scan_report_id)
        )
        return _to_bytes(
            rules_to_json_v2(
                rules,
                metadata,
                tables,
                field_mappings,
                type_fields,
                nlp_exclusions,
                domain_concepts,
            )
        )
    except Exception as e:
        logging.error(f"Error building rules JSON v2: {e!s}")
        update_job_status(
            scan_report=scan_report_id,
            stage=JobStageType.DOWNLOAD_RULES,
            status=StageStatusType.FAILED,
            details=f"Error building rules JSON v2 for scan report {scan_report_id}: {e!s}",
        )
        raise e


# The rules SSSOM is built from: only the *_concept_id rules. Each carries its
# mapping's concept, while the other rules Mapper creates for a mapping (source
# values, person_id, dates) aren't written to SSSOM. Concept domain, vocabulary
# and vocabulary version are for SSSOM's object_category / other /
# object_source_version. author_orcid is the ORCID iD of the user who made the
# mapping (for author_id, only written when asked for). ``table_suffix`` picks
# the temp rules table
# (temp_rules_export_<scan_report_id>_<table_suffix>), so a registry publish and a
# rules export of the same scan report don't share one.
SSSOM_RULES_QUERY = """
    SELECT
        temp_rules.sr_concept_id,
        temp_rules.source_table,
        temp_rules.source_field,
        temp_rules.term_mapping_value,
        temp_rules.dest_field,
        temp_rules.concept_id,
        temp_rules.concept_name,
        temp_rules.creation_type,
        temp_rules.confidence,
        temp_rules.description,
        temp_rules.created_at,
        omop_concept.domain_id AS concept_domain,
        omop_concept.vocabulary_id AS concept_vocabulary,
        omop_vocabulary.vocabulary_version,
        author_profile.orcid AS author_orcid
    FROM temp_rules_export_%(scan_report_id)s_{table_suffix} AS temp_rules
    LEFT JOIN omop.concept AS omop_concept
        ON omop_concept.concept_id = temp_rules.concept_id
    LEFT JOIN omop.vocabulary AS omop_vocabulary
        ON omop_vocabulary.vocabulary_id = omop_concept.vocabulary_id
    LEFT JOIN mapping_scanreportconcept AS sr_concept
        ON sr_concept.id = temp_rules.sr_concept_id
    LEFT JOIN users_profile AS author_profile
        ON author_profile.user_id = sr_concept.created_by_id
    WHERE right(temp_rules.dest_field, 11) = '_concept_id'
    ORDER BY
        temp_rules.source_table,
        temp_rules.source_field,
        temp_rules.sr_concept_id,
        temp_rules.dest_table,
        temp_rules.dest_field;
"""


def fetch_sssom_rules(
    scan_report_id: int, table_suffix: str = "sssom"
) -> list[dict[str, Any]]:
    """
    The rows write_sssom_tsv needs, from a temp rules table already filled by
    create_update_temp_rules_table_query with the same ``table_suffix``.
    """
    if not table_suffix.isidentifier():
        raise ValueError(f"Invalid temp table suffix: {table_suffix!r}")
    return _fetch_rows(
        SSSOM_RULES_QUERY.format(table_suffix=table_suffix), scan_report_id
    )


def get_creator(user_id: int) -> tuple[str | None, str | None]:
    """The username and profile ORCID iD (None if not filled in) of a user."""
    query = """
        SELECT auth_user.username, users_profile.orcid
        FROM auth_user
        LEFT JOIN users_profile ON users_profile.user_id = auth_user.id
        WHERE auth_user.id = %(user_id)s;
    """
    result = pg_hook.get_first(query, parameters={"user_id": user_id})
    return (result[0], result[1]) if result else (None, None)


# The set slots the API may prefill (from the set's latest published version in
# the registry) in a plain export. Never mapping_set_version, as the scan
# report's mappings may have changed since that version, so the file isn't it;
# nor license, which the publisher chooses each time they publish. The file's
# notes say these must be added.
PREFILL_SET_SLOTS = ("mapping_set_title", "mapping_set_description")


def build_rules_sssom(
    scan_report_id: int,
    user_id: int,
    mapper_version: str | None = None,
    mapping_set_id: str | None = None,
    set_metadata: dict[str, str] | None = None,
    set_metadata_version: str | None = None,
) -> BytesIO:
    """
    Builds the rules as an SSSOM TSV file (see libs/rules_export/sssom.py).

    Args:
        - scan_report_id: int, the id of the scan report
        - user_id: int, the id of the user exporting the file (the file's creator)
        - mapper_version: str, the exporting Carrot-Mapper version, if known
        - mapping_set_id: str, the scan report's set_uri, sent by the API
          (registry.services.scan_report_set_uri); left out if not given
        - set_metadata: dict, the title and description of the set's latest
          published version, sent by the API
          (registry.services.latest_published_set_metadata); other slots are
          ignored
        - set_metadata_version: str, the version set_metadata is from, for
          the file's notes

    A vocabulary ("V") mapping's subject is its code in its field's vocabulary,
    as when publishing (fails if the data dictionary gives a V mapping's field
    no vocabulary). The metadata block ends with comments saying which slots
    were copied from which version in the registry, and naming the slots a
    registry needs that the file lacks (always the license and the version).

    Returns:
        - BytesIO, the rules in SSSOM TSV format
    """
    try:
        rules = fetch_sssom_rules(scan_report_id)
        # As registry_import's prepare_source: e.g. ICD10:Z99.1, from the scan
        # report's data dictionary
        add_source_vocabularies(scan_report_id, rules)
        creator_username, creator_orcid = get_creator(user_id)
        prefill = {
            slot: value
            for slot, value in (set_metadata or {}).items()
            if slot in PREFILL_SET_SLOTS and isinstance(value, str)
        }
        sssom_tsv = write_sssom_tsv(
            rules,
            created=datetime.now(UTC),
            mapper_version=mapper_version,
            creator_username=creator_username,
            creator_orcid=creator_orcid,
            # So a file exported here and uploaded to a registry elsewhere (e.g.
            # from a TRE) keeps one identity across versions, without clashing
            # with another instance's scan report of the same id.
            set_metadata={"mapping_set_id": mapping_set_id, **prefill},
            registry_notes=True,
            copied_slots=prefill,
            copied_from_version=set_metadata_version,
        )
        return _to_bytes(sssom_tsv)
    except Exception as e:
        logging.error(f"Error building rules SSSOM: {e!s}")
        update_job_status(
            scan_report=scan_report_id,
            stage=JobStageType.DOWNLOAD_RULES,
            status=StageStatusType.FAILED,
            details=f"Error building rules SSSOM for scan report {scan_report_id}: {e!s}",
        )
        raise e
