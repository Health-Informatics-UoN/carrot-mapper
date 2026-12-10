import pytest
from libs.rules_export.helpers import clean_name, parse_constant

BOM = chr(0xFEFF)


@pytest.mark.parametrize(
    "name, expected", [("notes.csv", "notes.csv"), (f"{BOM}notes.csv", "notes.csv")]
)
def test_clean_name_removes_the_bom(name, expected):
    assert clean_name(name) == expected


def test_parse_constant_exports_only_concept_ids_as_numbers():
    assert parse_constant("language_concept_id", "4180186") == 4180186
    # Text that happens to be digits stays text
    assert parse_constant("note_title", "2026") == "2026"
