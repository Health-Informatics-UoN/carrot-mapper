"""
Auto-mapping and reuse on a note / note_nlp column whose values fill one
concept field (e.g. note_type -> note_class_concept_id): each value takes at
most one concept, and the column itself none, as the API enforces for concepts
mapped by hand.
"""

from libs.auto_mapping.find_matched_concepts import create_matched_concepts
from libs.auto_mapping.find_standard_V_concepts import create_standard_concepts
from libs.queries import (
    drop_value_mapped_conflicts_query,
    validate_reused_concepts_query,
    value_mapped_columns_query,
)


def _kwargs(validated_params):
    class FakeTaskInstance:
        def xcom_pull(self, task_ids):
            return validated_params

    return {"ti": FakeTaskInstance()}


def test_value_mapped_columns_leave_out_the_term_column():
    # A note_nlp table's terms can have several concepts each, as on any table
    assert "omop_field.field <> 'note_nlp_concept_id'" in value_mapped_columns_query
    assert "sr_table.table_role IN ('note', 'note_nlp')" in value_mapped_columns_query
    assert "field_mapping.map_values" in value_mapped_columns_query


def test_conflicts_are_values_with_another_concept_or_several_candidates():
    query = drop_value_mapped_conflicts_query("temp_x", "value_id", "concept")
    assert query.lstrip().startswith("DELETE FROM temp_x AS candidate")
    assert value_mapped_columns_query in query
    # The value already has a different concept...
    assert "sr_concept.object_id = candidate.value_id" in query
    assert "sr_concept.concept_id <> candidate.concept" in query
    # ...or more than one concept is a candidate for it
    assert "other.value_id = candidate.value_id" in query
    assert "other.concept <> candidate.concept" in query


def test_row_filter_applies_to_both_sides():
    query = drop_value_mapped_conflicts_query(
        "temp_x", "value_id", "concept", rows="{row}.kind = 'value'"
    )
    assert "candidate.kind = 'value'" in query
    assert "other.kind = 'value'" in query


def _run_query(create, module, mocker, pairs_key):
    mock_run = mocker.patch(f"libs.auto_mapping.{module}.pg_hook.run")
    mocker.patch(f"libs.auto_mapping.{module}.update_job_status")
    create(**_kwargs({"scan_report_id": 1, "table_id": 2, pairs_key: [{"x": 1}]}))
    assert mock_run.call_count == 1
    return mock_run.call_args.args[0], mock_run.call_args.kwargs["parameters"]


def test_vocabulary_concepts_skip_conflicting_values(mocker):
    query, parameters = _run_query(
        create_standard_concepts,
        "find_standard_V_concepts",
        mocker,
        "field_vocab_pairs",
    )
    conflicts = drop_value_mapped_conflicts_query(
        "temp_standard_concepts_%(table_id)s", "sr_value_id", "standard_concept_id"
    )
    # Removed from the candidates before any are inserted
    assert query.startswith(conflicts)
    assert query.index(conflicts) < query.index("INSERT INTO mapping_scanreportconcept")
    assert parameters == {"table_id": 2}


def test_matched_concepts_skip_conflicting_values(mocker):
    query, parameters = _run_query(
        create_matched_concepts, "find_matched_concepts", mocker, "field_domain_pairs"
    )
    conflicts = drop_value_mapped_conflicts_query(
        "temp_matched_concepts_%(table_id)s", "sr_value_id", "standard_concept_id"
    )
    assert query.startswith(conflicts)
    assert query.index(conflicts) < query.index("INSERT INTO mapping_scanreportconcept")
    assert parameters == {"table_id": 2}


def test_reuse_skips_column_concepts_and_conflicting_values():
    # Field-level concepts aren't reused onto a value-mapped column...
    assert (
        "AND temp_table.object_id IN (" + value_mapped_columns_query + ")"
        in validate_reused_concepts_query
    )
    # ...and a value only takes one concept
    assert (
        drop_value_mapped_conflicts_query(
            "temp_reuse_concepts_%(table_id)s",
            "object_id",
            "concept_id",
            rows="{row}.content_type_id = (SELECT id FROM django_content_type "
            "WHERE app_label = 'mapping' AND model = 'scanreportvalue')",
        )
        in validate_reused_concepts_query
    )
