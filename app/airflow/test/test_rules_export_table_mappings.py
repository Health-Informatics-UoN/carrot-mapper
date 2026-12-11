"""
JSON v2 export of table roles, table-level field mappings and type concepts
(note / note_nlp support). See
https://carrot.ac.uk/transform/rules_v2_notes_nlp for the format.
"""

import json

import pytest
from libs.rules_export.formats import (
    add_table_level_mappings,
    rules_to_json_v2,
    without_note_records,
)

METADATA = {"date_created": "2026-11-12T12:00:00+00:00", "dataset": "ds"}
TYPE_FIELDS = {
    "condition_occurrence": "condition_type_concept_id",
    "note": "note_type_concept_id",
}


def table(
    source_table, role, type_concept_id=None, person="patient_id", date="note_date"
):
    return {
        "source_table": source_table,
        "table_role": role,
        "type_concept_id": type_concept_id,
        "person_field": person,
        "date_field": date,
    }


def field_mapping(source_table, omop_field, source_field=None, constant_value=None):
    return {
        "source_table": source_table,
        "omop_field": omop_field,
        "source_field": source_field,
        "constant_value": constant_value,
    }


def rule(
    dest_table,
    dest_field,
    concept_id=None,
    source_field="snomed_code",
    value="22298006",
):
    """One row of the temp rules table for the NLP table, as the driver returns it."""
    return {
        "sr_concept_id": 1,
        "source_table": "nlp.csv",
        "source_field": source_field,
        "term_mapping_value": value,
        "dest_table": dest_table,
        "dest_field": dest_field,
        "concept_id": concept_id,
        "concept_name": "Myocardial infarction",
    }


def test_note_table_becomes_a_row_block():
    result = {}

    add_table_level_mappings(
        result,
        [table("notes.csv", "note", type_concept_id=32817)],
        [
            field_mapping("notes.csv", "note_id", source_field="note_ref"),
            field_mapping("notes.csv", "note_text", source_field="text"),
            field_mapping("notes.csv", "language_concept_id", constant_value="4180186"),
            field_mapping("notes.csv", "note_title", constant_value="Letter"),
        ],
        TYPE_FIELDS,
    )

    assert result == {
        "note": {
            "notes.csv": {
                "person_id_mapping": {
                    "source_field": "patient_id",
                    "dest_field": "person_id",
                },
                "date_mapping": {
                    "source_field": "note_date",
                    "dest_field": ["note_datetime"],
                },
                "record_key": {"source_field": "note_ref"},
                "field_mappings": {"note_text": "text"},
                "constant_mappings": {
                    "language_concept_id": 4180186,
                    "note_title": "Letter",
                    "note_type_concept_id": 32817,
                },
            }
        }
    }


def test_incomplete_note_table_is_left_out():
    result = {}

    add_table_level_mappings(
        result,
        [table("notes.csv", "note", date=None)],
        [field_mapping("notes.csv", "note_id", source_field="note_ref")],
        TYPE_FIELDS,
    )

    assert result == {}


def test_note_nlp_block_gets_reference_copies_and_type():
    concept_mappings = {
        "code": {"1": {"note_nlp_concept_id": [1]}, "original_value": []}
    }
    result = {
        "note_nlp": {"nlp.csv": {"concept_mappings": concept_mappings}},
        "condition_occurrence": {"nlp.csv": {"concept_mappings": {}}},
    }

    add_table_level_mappings(
        result,
        [nlp_table(), NOTES],
        [
            *NLP_REQUIRED,
            field_mapping("nlp.csv", "nlp_system", constant_value="MedCAT"),
        ],
        TYPE_FIELDS,
    )

    assert result["note_nlp"]["nlp.csv"] == {
        "concept_mappings": concept_mappings,
        "references": {"note_id": {"table": "note", "source_field": "note_ref"}},
        "field_mappings": {"lexical_variant": "term"},
        "constant_mappings": {"nlp_system": "MedCAT"},
        # When the NLP system ran, not the note's date
        "date_mapping": {
            "source_field": "processed_on",
            "dest_field": ["nlp_datetime"],
        },
        "exclusion_flags": {
            "term_exists": {"exclude_values": {}, "included": "Y", "excluded": "N"}
        },
    }
    # note_nlp has no type concept field; the derived conditions get it
    assert result["condition_occurrence"]["nlp.csv"]["constant_mappings"] == {
        "condition_type_concept_id": 32858
    }


def test_standard_tables_only_get_their_type_concept():
    result = {"condition_occurrence": {"labs.csv": {"concept_mappings": {}}}}

    add_table_level_mappings(result, [table("labs.csv", "standard")], [], TYPE_FIELDS)

    assert result == {"condition_occurrence": {"labs.csv": {"concept_mappings": {}}}}


def test_type_concept_goes_on_every_block_of_its_table():
    result = {
        "condition_occurrence": {
            "labs.csv": {"concept_mappings": {}},
            "gp.csv": {"concept_mappings": {}},
        },
        "measurement": {"labs.csv": {"concept_mappings": {}}},
    }

    add_table_level_mappings(
        result,
        [table("labs.csv", "standard", type_concept_id=32817)],
        [],
        TYPE_FIELDS,
    )

    assert result["condition_occurrence"]["labs.csv"]["constant_mappings"] == {
        "condition_type_concept_id": 32817
    }
    assert "constant_mappings" not in result["condition_occurrence"]["gp.csv"]
    # No type concept field known for measurement
    assert "constant_mappings" not in result["measurement"]["labs.csv"]


def test_json_v2_keeps_note_nlp_concepts_without_source_value():
    rules = [
        rule("note_nlp", "note_nlp_concept_id", 4329847),
        rule("note_nlp", "note_nlp_source_concept_id", 4329847),
    ]

    cdm = json.loads(
        rules_to_json_v2(
            rules,
            METADATA,
            [nlp_table(), NOTES],
            NLP_REQUIRED,
            TYPE_FIELDS,
        )
    )["cdm"]

    block = cdm["note_nlp"]["nlp.csv"]
    assert block["concept_mappings"]["snomed_code"]["22298006"] == {
        "note_nlp_concept_id": [4329847],
        "note_nlp_source_concept_id": [4329847],
    }
    assert block["date_mapping"] == {
        "source_field": "processed_on",
        "dest_field": ["nlp_datetime"],
    }
    assert block["references"] == {
        "note_id": {"table": "note", "source_field": "note_ref"}
    }
    assert "person_id_mapping" not in block


def test_json_v2_without_table_level_mappings_is_unchanged():
    rules = [rule("condition_occurrence", "condition_concept_id", 4329847)]

    assert rules_to_json_v2(rules, METADATA) == rules_to_json_v2(
        rules, METADATA, [], [], {}
    )


def nlp_table(**link):
    return {
        **table("nlp.csv", "note_nlp", type_concept_id=32858),
        "source_domain_concept_id": None,
        "relationship_concept_id": None,
        "reverse_relationship_concept_id": None,
        "all_terms_apply": True,
        **link,
    }


# The note table a Note NLP table's terms belong to
NOTES = table("notes.csv", "note")
# What a Note NLP table needs mapped to be exported, and its note table's key
NLP_REQUIRED = [
    field_mapping("nlp.csv", "note_id", source_field="note_ref"),
    field_mapping("nlp.csv", "lexical_variant", source_field="term"),
    field_mapping("nlp.csv", "nlp_datetime", source_field="processed_on"),
    field_mapping("notes.csv", "note_id", source_field="note_ref"),
    field_mapping("notes.csv", "note_text", source_field="text"),
]

LINK = {
    "source_domain_concept_id": 905085,
    "relationship_concept_id": 900101,
    "reverse_relationship_concept_id": 900102,
}


def nlp_result():
    concept_mappings = {
        "code": {"1": {"note_nlp_concept_id": [1]}, "original_value": []}
    }
    return {
        "note_nlp": {"nlp.csv": {"concept_mappings": concept_mappings}},
        "condition_occurrence": {"nlp.csv": {"concept_mappings": {}}},
        "measurement": {"nlp.csv": {"concept_mappings": {}}},
        "condition_occurrence_other": {"labs.csv": {"concept_mappings": {}}},
    }


def test_derived_blocks_are_gated_on_note_nlp():
    result = nlp_result()

    add_table_level_mappings(result, [nlp_table(), NOTES], NLP_REQUIRED, TYPE_FIELDS)

    assert result["condition_occurrence"]["nlp.csv"]["derived_from"] == {
        "table": "note_nlp"
    }
    assert result["measurement"]["nlp.csv"]["derived_from"] == {"table": "note_nlp"}
    assert "derived_from" not in result["note_nlp"]["nlp.csv"]
    assert "derived_from" not in result["condition_occurrence_other"]["labs.csv"]


def test_derived_blocks_get_exclusions_and_links():
    result = nlp_result()

    add_table_level_mappings(
        result,
        [nlp_table(**LINK), NOTES],
        NLP_REQUIRED,
        TYPE_FIELDS,
        nlp_exclusions=[
            {
                "source_table": "nlp.csv",
                "source_field": "negated",
                "excluded_values": ["true", "1"],
            },
            {
                "source_table": "other.csv",
                "source_field": "x",
                "excluded_values": ["y"],
            },
        ],
        domain_concepts={"condition_occurrence": 900019},
    )

    assert result["condition_occurrence"]["nlp.csv"]["derived_from"] == {
        "table": "note_nlp",
        "exclude_values": {"negated": ["true", "1"]},
        "fact_relationship": {
            "domain_concept_id": 900019,
            "source_domain_concept_id": 905085,
            "relationship_concept_id": 900101,
            "reverse_relationship_concept_id": 900102,
        },
    }
    # No domain concept for measurement in the vocabulary: gated, not linked
    assert result["measurement"]["nlp.csv"]["derived_from"] == {
        "table": "note_nlp",
        "exclude_values": {"negated": ["true", "1"]},
    }


def test_json_v2_passes_nlp_settings_through():
    rules = [
        rule("note_nlp", "note_nlp_concept_id", 4329847),
        rule("condition_occurrence", "condition_concept_id", 4329847),
        rule("condition_occurrence", "condition_source_value"),
        rule(
            "condition_occurrence", "person_id", source_field="patient_id", value=None
        ),
    ]

    cdm = json.loads(
        rules_to_json_v2(
            rules,
            METADATA,
            [nlp_table(**LINK), NOTES],
            NLP_REQUIRED,
            TYPE_FIELDS,
            [
                {
                    "source_table": "nlp.csv",
                    "source_field": "negated",
                    "excluded_values": ["true"],
                }
            ],
            {"condition_occurrence": 900019},
        )
    )["cdm"]

    derived = cdm["condition_occurrence"]["nlp.csv"]["derived_from"]
    assert derived["exclude_values"] == {"negated": ["true"]}
    assert derived["fact_relationship"]["domain_concept_id"] == 900019


def note_rule(dest_field, value, concept_id, sr_concept_id, source_field="note_type"):
    """A rule for a value of a notes.csv column, as the rules export returns it."""
    return {
        "sr_concept_id": sr_concept_id,
        "source_table": "notes.csv",
        "source_field": source_field,
        "term_mapping_value": value,
        "dest_table": "note",
        "dest_field": dest_field,
        "concept_id": concept_id,
        "concept_name": f"Concept {concept_id}",
    }


def test_note_concept_field_from_values_becomes_value_mappings():
    note_fields = [
        field_mapping("notes.csv", "note_id", source_field="note_ref"),
        field_mapping("notes.csv", "note_text", source_field="text"),
        {
            **field_mapping(
                "notes.csv", "note_class_concept_id", source_field="note_type"
            ),
            "map_values": True,
        },
    ]
    rules = [
        note_rule("note_class_concept_id", "Outpatient note", 706556, 11),
        note_rule("note_class_concept_id", "Discharge summary", 706531, 12),
        # A second concept on a value: the first one is kept
        note_rule("note_class_concept_id", "Outpatient note", 999999, 13),
    ]

    cdm = json.loads(
        rules_to_json_v2(
            rules, METADATA, [table("notes.csv", "note")], note_fields, TYPE_FIELDS
        )
    )["cdm"]

    note = cdm["note"]["notes.csv"]
    assert note["value_mappings"] == {
        "note_class_concept_id": {
            "source_field": "note_type",
            "values": {"Outpatient note": 706556, "Discharge summary": 706531},
        }
    }
    # The column isn't copied, and its concepts don't make blocks of their own
    assert note["field_mappings"] == {"note_text": "text"}
    assert "concept_mappings" not in note
    assert list(cdm) == ["note"]


def test_note_nlp_section_from_values_keeps_term_concepts_separate():
    nlp_fields = [
        *NLP_REQUIRED,
        {
            **field_mapping("nlp.csv", "section_concept_id", source_field="section"),
            "map_values": True,
        },
    ]
    rules = [
        rule("note_nlp", "note_nlp_concept_id", 4329847),
        {
            **rule(
                "note_nlp",
                "section_concept_id",
                1234,
                source_field="section",
                value="History",
            ),
            "sr_concept_id": 2,
        },
    ]

    cdm = json.loads(
        rules_to_json_v2(rules, METADATA, [nlp_table(), NOTES], nlp_fields, TYPE_FIELDS)
    )["cdm"]

    block = cdm["note_nlp"]["nlp.csv"]
    assert block["value_mappings"] == {
        "section_concept_id": {"source_field": "section", "values": {"History": 1234}}
    }
    assert list(block["concept_mappings"]) == ["snomed_code"]


def vocabulary_mapping(vocabulary_id="SNOMED", source_field="snomed_code"):
    return {
        **field_mapping("nlp.csv", "note_nlp_concept_id", source_field=source_field),
        "map_values": False,
        "vocabulary_id": vocabulary_id,
    }


def test_term_codes_from_a_vocabulary_become_code_lookup():
    # No concepts are mapped in Mapper: the block is made for the lookup alone
    result: dict = {}
    mappings = [vocabulary_mapping(), *NLP_REQUIRED]

    add_table_level_mappings(
        result,
        [nlp_table(**LINK), NOTES],
        mappings,
        TYPE_FIELDS,
        nlp_exclusions=[
            {
                "source_table": "nlp.csv",
                "source_field": "negated",
                "excluded_values": ["true"],
            }
        ],
        domain_concepts={"condition_occurrence": 19},
    )

    block = result["note_nlp"]["nlp.csv"]
    assert block["date_mapping"] == {
        "source_field": "processed_on",
        "dest_field": ["nlp_datetime"],
    }
    assert block["references"]["note_id"]["source_field"] == "note_ref"
    # The codes aren't copied into note_nlp_concept_id
    assert block["field_mappings"] == {"lexical_variant": "term"}
    assert block["code_lookup"] == {
        "source_field": "snomed_code",
        "vocabulary_id": "SNOMED",
        "derived_records": {
            "person_id_mapping": {
                "source_field": "patient_id",
                "dest_field": "person_id",
            },
            "date_mapping": {"source_field": "note_date"},
            "type_concept_id": 32858,
            "exclude_values": {"negated": ["true"]},
            "fact_relationship": {
                "domain_concept_ids": {"condition_occurrence": 19},
                **LINK,
            },
        },
    }


def test_code_lookup_keeps_hand_mapped_term_concepts():
    rules = [
        rule("note_nlp", "note_nlp_concept_id", 1),
        rule("condition_occurrence", "condition_concept_id", 1),
    ]

    output = json.loads(
        rules_to_json_v2(
            rules,
            METADATA,
            [nlp_table(), NOTES],
            [vocabulary_mapping(), *NLP_REQUIRED],
            TYPE_FIELDS,
        )
    )["cdm"]

    block = output["note_nlp"]["nlp.csv"]
    assert block["code_lookup"]["vocabulary_id"] == "SNOMED"
    assert block["concept_mappings"]["snomed_code"]["22298006"] == {
        "note_nlp_concept_id": [1]
    }
    assert "derived_from" in output["condition_occurrence"]["nlp.csv"]


def test_term_column_from_values_keeps_its_usual_rules():
    rules = [
        rule("note_nlp", "note_nlp_concept_id", 1),
        rule("condition_occurrence", "condition_concept_id", 1),
    ]
    mapping = {
        **field_mapping("nlp.csv", "note_nlp_concept_id", source_field="snomed_code"),
        "map_values": True,
    }

    output = json.loads(
        rules_to_json_v2(
            rules, METADATA, [nlp_table(), NOTES], [mapping, *NLP_REQUIRED], TYPE_FIELDS
        )
    )["cdm"]

    block = output["note_nlp"]["nlp.csv"]
    assert "value_mappings" not in block and "code_lookup" not in block
    assert block["concept_mappings"]["snomed_code"]["22298006"] == {
        "note_nlp_concept_id": [1]
    }
    assert "condition_occurrence" in output


def test_code_lookup_needs_person_and_date():
    result: dict = {}
    add_table_level_mappings(
        result, [{**nlp_table(), "person_field": None}], [vocabulary_mapping()], {}
    )
    assert result == {}


def test_note_nlp_table_without_required_mappings_is_left_out():
    # Concepts are mapped, but the table's note_id / lexical_variant columns
    # aren't: its note_nlp records couldn't be written or linked, and its
    # derived records would lose their exclusions, so none of it is exported
    rules = [
        rule("note_nlp", "note_nlp_concept_id", 1),
        rule("condition_occurrence", "condition_concept_id", 1),
    ]
    for mappings in (
        [],
        [field_mapping("nlp.csv", "note_id", source_field="note_ref")],
        [field_mapping("nlp.csv", "lexical_variant", source_field="term")],
    ):
        output = json.loads(
            rules_to_json_v2(
                rules, METADATA, [nlp_table(), NOTES], mappings, TYPE_FIELDS
            )
        )["cdm"]
        assert output == {}, mappings


def test_note_nlp_table_left_out_keeps_other_tables():
    rules = [
        rule("note_nlp", "note_nlp_concept_id", 1),
        rule("condition_occurrence", "condition_concept_id", 1),
        {
            **rule("condition_occurrence", "condition_concept_id", 2),
            "sr_concept_id": 2,
            "source_table": "gp.csv",
        },
    ]
    output = json.loads(
        rules_to_json_v2(rules, METADATA, [nlp_table(), NOTES], [], TYPE_FIELDS)
    )["cdm"]
    assert list(output) == ["condition_occurrence"]
    assert list(output["condition_occurrence"]) == ["gp.csv"]


NLP_RULES = [
    rule("note_nlp", "note_nlp_concept_id", 1),
    rule("condition_occurrence", "condition_concept_id", 1),
]


def nlp_export(tables, mappings=NLP_REQUIRED, exclusions=()):
    return json.loads(
        rules_to_json_v2(NLP_RULES, METADATA, tables, mappings, TYPE_FIELDS, exclusions)
    )["cdm"]


NEGATED = {
    "source_table": "nlp.csv",
    "source_field": "negated",
    "excluded_values": ["true"],
}


def test_terms_need_exclusions_or_a_check_that_none_are_needed():
    unchecked = nlp_table(all_terms_apply=False)

    # Otherwise negated terms would become the patient's conditions
    assert list(nlp_export([unchecked, NOTES])) == ["note"]

    assert "condition_occurrence" in nlp_export([nlp_table(), NOTES])
    cdm = nlp_export([unchecked, NOTES], exclusions=[NEGATED])
    derived = cdm["condition_occurrence"]["nlp.csv"]["derived_from"]
    assert derived["exclude_values"] == {"negated": ["true"]}
    # term_exists follows from the same exclusions
    assert cdm["note_nlp"]["nlp.csv"]["exclusion_flags"]["term_exists"] == {
        "exclude_values": {"negated": ["true"]},
        "included": "Y",
        "excluded": "N",
    }


@pytest.mark.parametrize(
    "tables",
    [
        [nlp_table()],
        [nlp_table(), table("notes.csv", "note", date=None)],
        [nlp_table(), table("notes.csv", "standard")],
    ],
    ids=["no note table", "incomplete note table", "standard table"],
)
def test_terms_need_notes_to_belong_to(tables):
    # Transform stops on rules that refer to notes there aren't any of
    assert "note_nlp" not in nlp_export(tables)
    assert "condition_occurrence" not in nlp_export(tables)


def test_fixed_nlp_date():
    mappings = [m for m in NLP_REQUIRED if m["omop_field"] != "nlp_datetime"]
    assert "note_nlp" not in nlp_export([nlp_table(), NOTES], mappings)

    mappings += [field_mapping("nlp.csv", "nlp_datetime", constant_value="2026-11-01")]
    block = nlp_export([nlp_table(), NOTES], mappings)["note_nlp"]["nlp.csv"]
    assert block["constant_mappings"] == {
        "nlp_date": "2026-11-01",
        "nlp_datetime": "2026-11-01 00:00:00",
    }
    assert block["date_mapping"] == {"source_field": "note_date", "dest_field": []}


def test_several_columns_join_into_one_field():
    one = field_mapping("nlp.csv", "term_modifiers", source_field="negated")
    two = field_mapping("nlp.csv", "term_modifiers", source_field="subject")

    block = nlp_export([nlp_table(), NOTES], [*NLP_REQUIRED, one])["note_nlp"]
    assert block["nlp.csv"]["field_mappings"]["term_modifiers"] == "negated"
    assert "joined_mappings" not in block["nlp.csv"]

    block = nlp_export([nlp_table(), NOTES], [*NLP_REQUIRED, one, two])["note_nlp"]
    assert "term_modifiers" not in block["nlp.csv"]["field_mappings"]
    assert block["nlp.csv"]["joined_mappings"] == {
        "term_modifiers": ["negated", "subject"]
    }


def test_json_v1_leaves_out_what_it_cannot_hold():
    note_class = note_rule("note_class_concept_id", "Discharge summary", 706531, 12)
    diagnosis = {**note_class, "dest_table": "condition_occurrence"}
    lab = {**rule("measurement", "measurement_concept_id", 2), "source_table": "l.csv"}

    # Note tables keep the records of columns mapped to concepts. NLP tables keep
    # nothing: JSON v1 can't exclude their negated terms.
    assert without_note_records(
        [*NLP_RULES, note_class, diagnosis, lab], ["nlp.csv"]
    ) == [diagnosis, lab]
