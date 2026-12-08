import csv
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal

import pytest
import yaml
from libs.rules_export.sssom import (
    REGISTRY_REQUIRED_SLOTS,
    build_mapping_rows,
    creator_label,
    orcid_curie,
    registry_notes_lines,
    subject_id,
    vocab_curie,
    vocabulary_prefix,
    write_sssom_tsv,
)

CREATED = datetime(2026, 11, 3, 12, 0, tzinfo=UTC)

# person id in field "id", date of birth in field "dob"
PERSON_FIELD = {"source_field": "id"}
DOB_FIELD = {"source_field": "dob"}


def concept_rules(
    sr_concept_id,
    concept_id,
    concept_name,
    dest_table,
    own_fields,
    *,
    source_field="sex",
    source_table="demographics.csv",
    value=None,
    date_fields=(),
    **extra,
):
    """The rules Mapper's save_mapping_rules creates for one ScanReportConcept."""
    common = {
        "sr_concept_id": sr_concept_id,
        "source_table": source_table,
        "dest_table": dest_table,
        "concept_id": concept_id,
        "concept_name": concept_name,
        "concept_domain": "Gender",
        "concept_vocabulary": "Gender",
        "vocabulary_version": "v5.0 01-OCT-26",
        "creation_type": "M",
        "confidence": None,
        "created_at": datetime(2026, 1, 2, 9, 30),
        "description": None,
        "term_mapping_value": value,
        **extra,
    }
    rules = [
        {**common, "source_field": source_field, "dest_field": f} for f in own_fields
    ]
    rules.append({**common, **PERSON_FIELD, "dest_field": "person_id"})
    rules += [{**common, **DOB_FIELD, "dest_field": f} for f in date_fields]
    return rules


GENDER_FIELDS = ["gender_concept_id", "gender_source_concept_id", "gender_source_value"]
FEMALE = concept_rules(
    7, 8532, "FEMALE", "person", GENDER_FIELDS, value="F",
    date_fields=["birth_datetime"],
)  # fmt: skip
MALE = concept_rules(
    8, 8507, "MALE", "person", GENDER_FIELDS, value="M",
    date_fields=["birth_datetime"],
    created_at=datetime(2026, 2, 3, 10, 0),
)  # fmt: skip
WEIGHT = concept_rules(
    9, 3025315, "Body weight", "measurement",
    ["measurement_concept_id", "measurement_source_concept_id", "value_as_number"],
    source_field="weight",
    concept_domain="Measurement", concept_vocabulary="LOINC",
    vocabulary_version="LOINC 2.80",
)  # fmt: skip


def parse(tsv: str):
    lines = tsv.splitlines(keepends=True)
    meta = yaml.safe_load("".join(line[1:] for line in lines if line.startswith("#")))
    table = "".join(line for line in lines if not line.startswith("#"))
    rows = list(csv.DictReader(table.splitlines(keepends=True), delimiter="\t"))
    return meta, rows


def test_one_row_per_mapped_concept():
    # three concepts, each with several rules (incl. person_id and dates)
    rows = build_mapping_rows(FEMALE + MALE + WEIGHT)
    assert [r["object_id"] for r in rows] == ["OMOP:8532", "OMOP:8507", "OMOP:3025315"]


def test_value_mapping_row():
    row = build_mapping_rows(FEMALE)[0]
    assert row["subject_id"] == "carrot:sex/F"
    assert row["subject_label"] == "F"
    assert row["predicate_id"] == "skos:closeMatch"
    assert row["object_id"] == "OMOP:8532"
    assert row["object_label"] == "FEMALE"
    assert row["object_category"] == "Gender"
    assert row["other"] == "vocab:Gender"
    assert row["object_source_version"] == "v5.0 01-OCT-26"
    assert row["mapping_justification"] == "semapv:ManualMappingCuration"
    assert row["mapping_cardinality"] == "1:1"
    assert row["mapping_date"] == "2026-01-02"


@pytest.mark.parametrize("missing", [None, float("nan"), Decimal("NaN")])
def test_missing_values_are_left_blank(missing):
    """NULL (None) and not-a-number values aren't written as text."""
    rules = [
        {**r, "term_mapping_value": missing, "description": missing} for r in WEIGHT
    ]
    row = build_mapping_rows(rules)[0]
    assert row["subject_id"] == "carrot:weight"
    assert row["subject_label"] == "weight"
    assert row["comment"] == ""


def test_field_mapping_row():
    row = build_mapping_rows(WEIGHT)[0]
    assert row["subject_id"] == "carrot:weight"
    assert row["subject_label"] == "weight"
    assert row["object_id"] == "OMOP:3025315"
    assert row["other"] == "vocab:LOINC"


@pytest.mark.parametrize(
    "confidence, expected",
    [(Decimal("0.90"), "0.9"), (Decimal("1.00"), "1.0"), (Decimal("0.05"), "0.05")],
)
def test_confidence_from_numeric_column(confidence, expected):
    """The confidence column is NUMERIC(3, 2), which the driver returns as Decimal."""
    rules = [{**r, "confidence": confidence} for r in FEMALE]
    assert build_mapping_rows(rules)[0]["confidence"] == expected


def test_mapping_date_is_the_utc_date():
    """created_at is a TIMESTAMPTZ: 23:30 in New York is already the next day in UTC."""
    new_york = timezone(timedelta(hours=-5))
    rules = [
        {**r, "created_at": datetime(2026, 2, 3, 23, 30, tzinfo=new_york)}
        for r in FEMALE
    ]
    assert build_mapping_rows(rules)[0]["mapping_date"] == "2026-02-04"


@pytest.mark.parametrize(
    "field, value, expected",
    [
        ("sex", "F", "carrot:sex/F"),
        ("weight", "", "carrot:weight"),
        ("diagnosis", "breast cancer", "carrot:diagnosis/breast%20cancer"),
        # "/" only ever separates the field from the value
        ("height/weight", "1/2", "carrot:height%2Fweight/1%2F2"),
        ("code", "A01:1", "carrot:code/A01%3A1"),
    ],
)
def test_subject_ids(field, value, expected):
    assert subject_id(field, value) == expected


def test_table_is_not_part_of_the_subject():
    """The same field/value mapped to the same concept in two tables: one row."""
    other_table = concept_rules(
        17, 8532, "FEMALE", "person", GENDER_FIELDS, value="F",
        source_table="baseline.csv",
    )  # fmt: skip
    rows = build_mapping_rows(FEMALE + other_table)
    assert [(r["subject_id"], r["object_id"]) for r in rows] == [
        ("carrot:sex/F", "OMOP:8532")
    ]


def test_no_rows_for_person_id_and_date_rules():
    rows = build_mapping_rows(FEMALE)
    assert len(rows) == 1


def test_cardinality():
    # sex/F -> FEMALE only; sex/M -> MALE only: one-to-one
    # weight -> Body weight and to Body height: one subject, two objects
    # (and Body weight is only mapped from weight)
    weight_and_height = concept_rules(
        10, 3036277, "Body height", "measurement", ["measurement_concept_id"],
        source_field="weight",
    )  # fmt: skip
    # two values mapped to the same concept: many subjects, one object
    male_alias = concept_rules(
        11, 8507, "MALE", "person", ["gender_concept_id"], value="Male",
    )  # fmt: skip
    rows = build_mapping_rows(FEMALE + MALE + WEIGHT + weight_and_height + male_alias)
    assert {
        (r["subject_id"], r["object_id"]): r["mapping_cardinality"] for r in rows
    } == {
        ("carrot:sex/F", "OMOP:8532"): "1:1",
        ("carrot:sex/M", "OMOP:8507"): "n:1",
        ("carrot:sex/Male", "OMOP:8507"): "n:1",
        ("carrot:weight", "OMOP:3025315"): "1:n",
        ("carrot:weight", "OMOP:3036277"): "1:n",
    }


def test_cardinality_n_to_n():
    # sex/F -> FEMALE and MALE; sex/M -> MALE
    female_also_male = concept_rules(
        12, 8507, "MALE", "person", ["gender_concept_id"], value="F",
    )  # fmt: skip
    rows = build_mapping_rows(FEMALE + female_also_male + MALE)
    assert {
        (r["subject_id"], r["object_id"]): r["mapping_cardinality"] for r in rows
    } == {
        ("carrot:sex/F", "OMOP:8532"): "1:n",
        ("carrot:sex/F", "OMOP:8507"): "n:n",
        ("carrot:sex/M", "OMOP:8507"): "n:1",
    }


@pytest.mark.parametrize(
    "creation_type, justification",
    [
        ("M", "semapv:ManualMappingCuration"),
        ("V", "semapv:MappingChaining"),
        ("R", "semapv:MappingChaining"),
        ("X", "semapv:LexicalMatching"),
        ("?", "semapv:UnspecifiedMatching"),
    ],
)
def test_mapping_justification(creation_type, justification):
    rules = [{**r, "creation_type": creation_type} for r in FEMALE]
    assert build_mapping_rows(rules)[0]["mapping_justification"] == justification


def test_awkward_values_are_kept_intact():
    rules = [
        {**r, "term_mapping_value": "a/b c\tdef", "description": "line one\nline two"}
        for r in FEMALE
    ]
    row = build_mapping_rows(rules)[0]
    assert row["subject_id"] == "carrot:sex/a%2Fb%20c%09def"
    # labels and comments are kept intact; the TSV writer quotes them
    assert row["subject_label"] == "a/b c\tdef"
    assert row["comment"] == "line one\nline two"


def test_missing_concept_is_an_error():
    with pytest.raises(ValueError, match="no concept_id"):
        build_mapping_rows([{**r, "concept_id": None} for r in FEMALE])


def test_full_file_metadata_and_columns():
    tsv = write_sssom_tsv(
        FEMALE + MALE + WEIGHT,
        created=CREATED,
        mapper_version="4.3.1",
        creator_username="jane_doe",
        creator_orcid="0000-0002-1825-009X",
    )
    meta, rows = parse(tsv)

    # the metadata block: prefixes, creator, tool and dates only
    assert meta == {
        "curie_map": {
            "carrot": "https://carrot.ac.uk/registry/terms/",
            "OMOP": "https://athena.ohdsi.org/search-terms/terms/",
            "skos": "http://www.w3.org/2004/02/skos/core#",
            "semapv": "https://w3id.org/semapv/vocab/",
            "orcid": "https://orcid.org/",
        },
        "creator_id": ["orcid:0000-0002-1825-009X"],
        "creator_label": ["Jane Doe"],
        "mapping_tool": "carrot-mapper",
        "mapping_tool_version": "4.3.1",
        "publication_date": "2026-11-03",
    }

    assert list(rows[0]) == [
        "subject_id",
        "subject_label",
        "predicate_id",
        "object_id",
        "object_label",
        "object_category",
        "other",
        "object_source_version",
        "mapping_justification",
        "mapping_cardinality",
        "mapping_date",  # differs between rows, so stays a column
    ]
    assert [r["other"] for r in rows] == ["vocab:Gender", "vocab:Gender", "vocab:LOINC"]
    assert [r["object_source_version"] for r in rows] == [
        "v5.0 01-OCT-26",
        "v5.0 01-OCT-26",
        "LOINC 2.80",
    ]


def test_shared_mapping_date_moves_to_metadata_but_per_mapping_columns_stay():
    meta, rows = parse(write_sssom_tsv(FEMALE, created=CREATED))
    # one row: its mapping date is shared by every mapping...
    assert meta["mapping_date"] == "2026-01-02"
    assert "mapping_date" not in rows[0]
    # ...but the vocabulary, its version and the cardinality stay columns
    assert "object_source_version" not in meta
    assert rows[0]["other"] == "vocab:Gender"
    assert rows[0]["object_source_version"] == "v5.0 01-OCT-26"
    assert rows[0]["mapping_cardinality"] == "1:1"


def test_tool_version_left_out_when_unknown():
    meta, _ = parse(write_sssom_tsv(WEIGHT, created=CREATED))
    assert meta["mapping_tool"] == "carrot-mapper"
    assert "mapping_tool_version" not in meta


def test_creator_without_orcid_has_no_creator_id():
    meta, _ = parse(
        write_sssom_tsv(WEIGHT, created=CREATED, creator_username="jane_doe")
    )
    assert meta["creator_label"] == ["Jane Doe"]
    assert "creator_id" not in meta
    assert "orcid" not in meta["curie_map"]


def with_author(rules, orcid):
    return [{**rule, "author_orcid": orcid} for rule in rules]


AUTHORED = with_author(FEMALE, "0000-0001-5109-3700") + with_author(MALE, None)


def test_author_ids_left_out_unless_asked_for():
    """A mapping author's ORCID iD is only published when they've agreed."""
    tsv = write_sssom_tsv(AUTHORED, created=CREATED)
    meta, rows = parse(tsv)
    assert "author_id" not in rows[0]
    assert "orcid" not in meta["curie_map"]
    assert "0000-0001-5109-3700" not in tsv


def test_author_ids_per_mapping_when_asked_for():
    meta, rows = parse(
        write_sssom_tsv(AUTHORED, created=CREATED, include_author_ids=True)
    )
    # orcid is declared for author_id even without a creator ORCID iD
    assert meta["curie_map"]["orcid"] == "https://orcid.org/"
    assert "creator_id" not in meta
    assert [r["author_id"] for r in rows] == ["orcid:0000-0001-5109-3700", ""]


def test_author_ids_column_left_out_when_no_author_has_an_orcid():
    rules = with_author(FEMALE, None) + with_author(MALE, "not-an-orcid")
    meta, rows = parse(write_sssom_tsv(rules, created=CREATED, include_author_ids=True))
    assert "author_id" not in rows[0]
    assert "orcid" not in meta["curie_map"]


def test_creator_left_out_when_unknown():
    meta, _ = parse(write_sssom_tsv(WEIGHT, created=CREATED))
    assert "creator_label" not in meta
    assert "creator_id" not in meta


@pytest.mark.parametrize(
    "username, label",
    [
        ("john_smith", "John Smith"),
        ("John_Smith", "John Smith"),
        ("mary-jane_mcDonald", "Mary-jane McDonald"),
        ("anne_marie_smith", "Anne Marie Smith"),
        ("admin", "Admin"),
        ("_john__smith_", "John Smith"),
        ("", ""),
        (None, ""),
    ],
)
def test_creator_label(username, label):
    assert creator_label(username) == label


@pytest.mark.parametrize(
    "orcid, expected",
    [
        ("0000-0002-1825-0097", "orcid:0000-0002-1825-0097"),
        ("0000-0002-1694-233x", "orcid:0000-0002-1694-233X"),
        (" 0000-0002-1825-0097 ", "orcid:0000-0002-1825-0097"),
        ("", ""),
        (None, ""),
        ("https://orcid.org/0000-0002-1825-0097", ""),  # not the profile's format
    ],
)
def test_orcid_curie(orcid, expected):
    assert orcid_curie(orcid) == expected


def test_plain_export_carries_the_scan_reports_set_id(mocker):
    from libs.rules_export import file_services

    set_uri = "https://carrot.ac.uk/registry/mapping-sets/0b6c7f0e-5d4b-4c1e-9f57-0c4e2e7b8a11"
    mocker.patch.object(file_services, "fetch_sssom_rules", return_value=FEMALE)
    mocker.patch.object(file_services, "get_creator", return_value=("jane", None))

    tsv = file_services.build_rules_sssom(1, 2, mapping_set_id=set_uri)
    meta, _ = parse(tsv.getvalue().decode("utf-8"))
    assert meta["mapping_set_id"] == set_uri
    assert "license" not in meta

    # Without one (e.g. a run triggered by an older API), it is left out
    tsv = file_services.build_rules_sssom(1, 2)
    meta, _ = parse(tsv.getvalue().decode("utf-8"))
    assert "mapping_set_id" not in meta


SET_URI = (
    "https://carrot.ac.uk/registry/mapping-sets/0b6c7f0e-5d4b-4c1e-9f57-0c4e2e7b8a11"
)
FULL_SET = {
    "mapping_set_id": SET_URI,
    "mapping_set_version": "1.0.0",
    "mapping_set_title": "Demographics",
    "license": "https://creativecommons.org/publicdomain/zero/1.0/",
}


def note_lines(tsv: str) -> list[str]:
    return [line for line in tsv.splitlines() if line.startswith("##")]


def test_registry_notes_name_the_slots_a_registry_needs():
    tsv = write_sssom_tsv(
        FEMALE, CREATED, set_metadata={"mapping_set_id": SET_URI}, registry_notes=True
    )
    notes = "\n".join(note_lines(tsv))
    assert "To publish this file to a mappings registry" in notes
    for slot in ("mapping_set_version", "license", "mapping_set_title"):
        assert f"##   {slot}: " in notes
    assert "mapping_set_id" not in notes
    assert "## Tip: edit this file in a plain text editor" in notes
    # the notes come last in the metadata block, and are YAML comments
    lines = tsv.splitlines()
    first_column_line = next(i for i, l in enumerate(lines) if not l.startswith("#"))
    assert lines[first_column_line - 1].startswith("##")
    meta, rows = parse(tsv)
    assert meta["mapping_set_id"] == SET_URI and len(rows) == 1


def test_no_registry_notes_when_every_slot_is_there_or_not_asked_for():
    assert (
        note_lines(
            write_sssom_tsv(FEMALE, CREATED, set_metadata=FULL_SET, registry_notes=True)
        )
        == []
    )
    assert note_lines(write_sssom_tsv(FEMALE, CREATED)) == []
    assert registry_notes_lines(FULL_SET) == []
    assert len(registry_notes_lines({})) == 2 + len(REGISTRY_REQUIRED_SLOTS)


def test_file_with_registry_notes_parses_as_the_registry_reads_it():
    from libs.registry_import.full_validate_and_load_parse import parse_sssom

    plain = write_sssom_tsv(FEMALE, CREATED, set_metadata={"mapping_set_id": SET_URI})
    noted = write_sssom_tsv(
        FEMALE, CREATED, set_metadata={"mapping_set_id": SET_URI}, registry_notes=True
    )
    parsed = parse_sssom(noted)
    assert parsed.issues == []
    assert parsed.metadata == parse_sssom(plain).metadata
    assert len(parsed.rows) == 1


def test_plain_export_copies_title_and_description_but_never_version_or_license(
    mocker,
):
    from libs.rules_export import file_services

    mocker.patch.object(file_services, "fetch_sssom_rules", return_value=FEMALE)
    mocker.patch.object(file_services, "get_creator", return_value=("jane", None))
    published = {
        "mapping_set_title": "Demographics",
        "mapping_set_description": "Sex and date of birth",
        "license": "https://creativecommons.org/publicdomain/zero/1.0/",
        "mapping_set_version": "2.0.0",
        "mapping_set_id": "https://elsewhere.example/set",
    }
    tsv = (
        file_services.build_rules_sssom(
            1,
            2,
            mapping_set_id=SET_URI,
            set_metadata=published,
            set_metadata_version="1.2.0",
        )
        .getvalue()
        .decode("utf-8")
    )
    meta, _ = parse(tsv)
    assert meta["mapping_set_id"] == SET_URI
    assert meta["mapping_set_title"] == "Demographics"
    assert meta["mapping_set_description"] == "Sex and date of birth"
    assert "license" not in meta
    assert "mapping_set_version" not in meta
    notes = note_lines(tsv)
    assert notes[0] == (
        "## mapping_set_title and mapping_set_description copied from version "
        "1.2.0, the latest published version of this set in the mappings "
        "registry (CMR): check they still describe these mappings."
    )
    added = "\n".join(notes[1:])
    assert "##   mapping_set_version: " in added and "##   license: " in added
    assert "mapping_set_title:" not in added


def test_copied_note_without_a_version_and_only_for_copied_slots():
    lines = registry_notes_lines(
        {"mapping_set_title": "Demographics"},
        copied_slots=["mapping_set_title", "mapping_set_description"],
    )
    assert lines[0] == (
        "# mapping_set_title copied from the latest published version of this "
        "set in the mappings registry (CMR): check it still describes these "
        "mappings."
    )


def test_plain_export_of_an_unpublished_scan_report_says_what_to_add(mocker):
    from libs.rules_export import file_services

    mocker.patch.object(file_services, "fetch_sssom_rules", return_value=FEMALE)
    mocker.patch.object(file_services, "get_creator", return_value=("jane", None))
    tsv = file_services.build_rules_sssom(1, 2, mapping_set_id=SET_URI)
    notes = "\n".join(note_lines(tsv.getvalue().decode("utf-8")))
    for slot in ("mapping_set_version", "license", "mapping_set_title"):
        assert slot in notes


def test_plain_export_gives_vocabulary_mappings_their_vocabulary_subject(mocker):
    from libs.rules_export import file_services

    # as SSSOM_RULES_QUERY returns them: *_concept_id rules, no vocabulary yet
    rules = [
        {k: v for k, v in r.items() if not k.startswith("source_vocabulary")}
        for r in icd10_rules(11, "Z99.1")
        if r["dest_field"].endswith("_concept_id")
    ]
    mocker.patch.object(file_services, "fetch_sssom_rules", return_value=rules)
    mocker.patch.object(file_services, "get_creator", return_value=("jane", None))
    lookup = mocker.patch(
        "libs.rules_export.field_vocabularies.field_vocabularies",
        return_value={
            ("deaths.csv", "DEATHCAUSE_DIAG_1_CD"): ("ICD10", "2021 Release")
        },
    )
    tsv = file_services.build_rules_sssom(1, 2, mapping_set_id=SET_URI)
    meta, rows = parse(tsv.getvalue().decode("utf-8"))
    lookup.assert_called_once_with(1)
    assert rows[0]["subject_id"] == "ICD10:Z99.1"
    assert rows[0]["subject_source_version"] == "2021 Release"
    assert "ICD10" in meta["curie_map"]


def test_plain_export_fails_when_a_vocabulary_mappings_field_has_no_vocabulary(
    mocker,
):
    from libs.rules_export import file_services
    from libs.rules_export.field_vocabularies import FieldVocabularyError

    rules = [
        r for r in icd10_rules(11, "Z99.1") if r["dest_field"].endswith("_concept_id")
    ]
    mocker.patch.object(file_services, "fetch_sssom_rules", return_value=rules)
    mocker.patch.object(file_services, "get_creator", return_value=("jane", None))
    mocker.patch(
        "libs.rules_export.field_vocabularies.field_vocabularies", return_value={}
    )
    status = mocker.patch.object(file_services, "update_job_status")
    with pytest.raises(FieldVocabularyError, match="DEATHCAUSE_DIAG_1_CD"):
        file_services.build_rules_sssom(1, 2, mapping_set_id=SET_URI)
    assert "DEATHCAUSE_DIAG_1_CD" in status.call_args.kwargs["details"]


# A code in an ICD10 field (data dictionary), auto-mapped through "Maps to"
def icd10_rules(sr_concept_id, value, source_field="DEATHCAUSE_DIAG_1_CD", **extra):
    return concept_rules(
        sr_concept_id, 46273390, "Dependence on renal dialysis", "observation",
        ["observation_concept_id", "observation_source_concept_id"],
        source_field=source_field, source_table="deaths.csv", value=value,
        concept_domain="Observation", concept_vocabulary="SNOMED",
        vocabulary_version="2026-02-01", creation_type="V",
        source_vocabulary="ICD10", source_vocabulary_version="2021 Release",
        **extra,
    )  # fmt: skip


def test_vocabulary_mapping_subject_is_its_code_in_its_vocabulary():
    row = build_mapping_rows(icd10_rules(11, "Z99.1"))[0]
    assert row["subject_id"] == "ICD10:Z99.1"
    assert row["subject_label"] == "Z99.1"
    assert row["subject_source_version"] == "2021 Release"
    assert row["object_id"] == "OMOP:46273390"
    assert row["object_source_version"] == "2026-02-01"
    assert row["mapping_justification"] == "semapv:MappingChaining"


def test_vocabulary_mapping_without_its_vocabulary_keeps_the_carrot_subject():
    rules = [{**r, "source_vocabulary": None} for r in icd10_rules(11, "Z99.1")]
    row = build_mapping_rows(rules)[0]
    assert row["subject_id"] == "carrot:DEATHCAUSE_DIAG_1_CD/Z99.1"
    assert row["subject_source_version"] == ""
    assert row["mapping_justification"] == "semapv:MappingChaining"


@pytest.mark.parametrize("creation_type", ["M", "R", "X"])
def test_only_vocabulary_mappings_use_the_vocabulary_subject(creation_type):
    rules = [{**r, "creation_type": creation_type} for r in icd10_rules(11, "Z99.1")]
    row = build_mapping_rows(rules)[0]
    assert row["subject_id"] == "carrot:DEATHCAUSE_DIAG_1_CD/Z99.1"
    assert row["subject_source_version"] == ""


def test_same_code_in_two_fields_of_a_vocabulary_is_one_mapping():
    rows = build_mapping_rows(
        icd10_rules(11, "Z99.1") + icd10_rules(12, "Z99.1", source_field="DIAG_2")
    )
    assert [r["subject_id"] for r in rows] == ["ICD10:Z99.1"]


def test_vocabulary_prefix_is_declared_and_its_version_is_a_column():
    meta, rows = parse(write_sssom_tsv(FEMALE + icd10_rules(11, "Z99.1"), CREATED))
    assert meta["curie_map"]["ICD10"] == "https://icd.who.int/browse10/2019/en#/"
    assert "subject_source_version" in rows[0]
    assert [r["subject_source_version"] for r in rows] == ["", "2021 Release"]


def test_file_without_vocabulary_mappings_has_no_vocabulary_columns_or_prefixes():
    meta, rows = parse(write_sssom_tsv(FEMALE, CREATED))
    assert "subject_source_version" not in rows[0]
    assert set(meta["curie_map"]) == {"carrot", "OMOP", "skos", "semapv"}


@pytest.mark.parametrize(
    "vocabulary_id, prefix, namespace",
    [
        ("SNOMED", "SNOMED", "http://snomed.info/id/"),
        ("dm+d", "dmd", "https://carrot.ac.uk/registry/vocabularies/dm%2Bd/"),
        (
            "UK Biobank",
            "UK_Biobank",
            "https://carrot.ac.uk/registry/vocabularies/UK%20Biobank/",
        ),
        (
            "CO-CONNECT",
            "CO-CONNECT",
            "https://carrot.ac.uk/registry/vocabularies/CO-CONNECT/",
        ),
        ("1Vocab", "_1Vocab", "https://carrot.ac.uk/registry/vocabularies/1Vocab/"),
    ],
)
def test_vocabulary_prefix(vocabulary_id, prefix, namespace):
    assert vocabulary_prefix(vocabulary_id) == (prefix, namespace)


def vocabulary_rules(sr_concept_id, value, vocabulary_id, **extra):
    """icd10_rules, with the code in another vocabulary."""
    rules = icd10_rules(sr_concept_id, value, **extra)
    return [{**r, "source_vocabulary": vocabulary_id} for r in rules]


@pytest.mark.parametrize(
    "first, second, prefix",
    [("UK Biobank", "UK/Biobank", "UK_Biobank"), ("dm+d", "dmd", "dmd")],
)
def test_vocabularies_with_the_same_prefix_and_different_namespaces_fail(
    first, second, prefix
):
    rules = vocabulary_rules(11, "A1", first) + vocabulary_rules(
        12, "B2", second, source_field="DIAG_2"
    )
    with pytest.raises(ValueError, match=f"the prefix '{prefix}'"):
        write_sssom_tsv(rules, CREATED)


def test_one_vocabulary_in_two_fields_declares_its_prefix_once():
    rules = vocabulary_rules(11, "A1", "UK Biobank") + vocabulary_rules(
        12, "B2", "UK Biobank", source_field="DIAG_2"
    )
    meta, _ = parse(write_sssom_tsv(rules, CREATED))
    assert meta["curie_map"]["UK_Biobank"] == (
        "https://carrot.ac.uk/registry/vocabularies/UK%20Biobank/"
    )


def test_vocab_curie_encodes_the_code():
    assert vocab_curie("ICDO3", "8211/3-C50.0") == "ICDO3:8211%2F3-C50.0"


def test_vocabulary_prefixes_match_the_api_migration_that_seeds_them():
    """The API's registry migration 0011 seeds a copy of VOCABULARY_PREFIXES."""
    import ast
    from pathlib import Path

    from libs.rules_export.sssom import VOCABULARY_FALLBACK_IRI, VOCABULARY_PREFIXES

    path = (
        Path(__file__).resolve().parents[2]
        / "api/registry/migrations/0011_vocabulary_prefixes.py"
    )
    if not path.exists():  # e.g. the Airflow image, without the API's code
        pytest.skip("API code not available")
    seeded = {}
    for node in ast.parse(path.read_text()).body:
        if isinstance(node, ast.Assign) and node.targets[0].id == "VOCABULARY_PREFIXES":
            for key, value in zip(node.value.keys, node.value.values):
                if isinstance(value, ast.JoinedStr):  # f"{FALLBACK}x/"
                    tail = "".join(
                        v.value for v in value.values if isinstance(v, ast.Constant)
                    )
                    seeded[key.value] = VOCABULARY_FALLBACK_IRI + tail
                else:
                    seeded[key.value] = value.value
    assert seeded == dict(VOCABULARY_PREFIXES.values())
