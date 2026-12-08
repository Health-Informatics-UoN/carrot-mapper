from pathlib import Path

import pytest
from libs.rules_export import field_vocabularies as fv

DD_CSV = (
    "﻿csv_file_name,field_name,code,value\n"
    "deaths.csv,DEATHCAUSE_DIAG_1_CD,icd10,\n"
    "deaths.csv,PROC,read,\n"
    "deaths.csv,OTHER,NOTAVOCAB,\n"
    "deaths.csv,sex,M,Male\n"
    "deaths.csv,domain_only,,\n"
)


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows
        self.params = None

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, query, params):
        self.params = params

    def fetchall(self):
        return [r for r in self.rows if r[0].upper() in self.params["vocabulary_ids"]]


class FakeConn:
    def __init__(self, cursor):
        self._cursor = cursor

    def cursor(self):
        return self._cursor

    def close(self):
        pass


@pytest.fixture
def dd(mocker, tmp_path):
    """A scan report with the data dictionary DD_CSV and OMOP's ICD10 and Read."""

    def download(container_name, blob_name):
        assert container_name == "data-dictionaries"
        path = Path(tmp_path / blob_name)
        path.write_text(DD_CSV, encoding="utf-8")
        return path

    get_first = mocker.patch.object(fv.pg_hook, "get_first", return_value=("dd_7.csv",))
    download_mock = mocker.patch.object(
        fv, "download_blob_to_tmp", side_effect=download
    )
    cursor = FakeCursor([("ICD10", "2021 Release"), ("Read", None)])
    mocker.patch.object(fv.pg_hook, "get_conn", return_value=FakeConn(cursor))
    return {"get_first": get_first, "download": download_mock, "cursor": cursor}


def v_rule(field, value="Z99.1", creation_type="V"):
    return {
        "source_table": "deaths.csv",
        "source_field": field,
        "term_mapping_value": value,
        "creation_type": creation_type,
    }


def test_parse_reads_only_vocabulary_rows():
    rows = [
        {"﻿csv_file_name": "t", "field_name": "a", "code": " ICD10 ", "value": ""},
        {"csv_file_name": "t", "field_name": "b", "code": "M", "value": "Male"},
        {"csv_file_name": "t", "field_name": "c", "code": "", "value": ""},
    ]
    assert fv.parse_field_vocabularies(rows) == {("t", "a"): "ICD10"}


def test_field_vocabularies_resolve_to_omop_ids(dd):
    assert fv.field_vocabularies(7) == {
        ("deaths.csv", "DEATHCAUSE_DIAG_1_CD"): ("ICD10", "2021 Release"),
        ("deaths.csv", "PROC"): ("Read", ""),
    }
    assert dd["cursor"].params == {"vocabulary_ids": ["ICD10", "NOTAVOCAB", "READ"]}


def test_v_rules_get_their_fields_vocabulary(dd):
    rules = [
        v_rule("DEATHCAUSE_DIAG_1_CD"),
        v_rule("PROC", "7L1A0"),
        v_rule("sex", "M", "M"),
    ]
    fv.add_source_vocabularies(7, rules)
    assert rules[0]["source_vocabulary"] == "ICD10"
    assert rules[0]["source_vocabulary_version"] == "2021 Release"
    assert rules[1]["source_vocabulary"] == "Read"
    assert "source_vocabulary" not in rules[2]


def test_no_v_rules_means_no_data_dictionary_read(dd):
    fv.add_source_vocabularies(7, [v_rule("sex", "M", "M")])
    dd["get_first"].assert_not_called()
    dd["download"].assert_not_called()


def test_v_rules_without_a_data_dictionary_fail(dd):
    dd["get_first"].return_value = None
    with pytest.raises(fv.FieldVocabularyError, match="no data dictionary"):
        fv.add_source_vocabularies(7, [v_rule("DEATHCAUSE_DIAG_1_CD")])


def test_v_rule_in_a_field_without_a_vocabulary_fails(dd):
    with pytest.raises(fv.FieldVocabularyError, match="deaths.csv.sex"):
        fv.add_source_vocabularies(7, [v_rule("DEATHCAUSE_DIAG_1_CD"), v_rule("sex")])
