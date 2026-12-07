"""
The vocabulary of each field a scan report's data dictionary declares as holding a
vocabulary's codes, for the subjects of its vocabulary ("V") mappings in SSSOM
(see sssom.py).

Mapper doesn't store a field's vocabulary: auto-mapping reads it from the data
dictionary (rows with an empty ``value`` and the vocabulary_id in ``code``) and
only keeps the standard concepts it finds. V mappings are only ever made from a
data dictionary, so the same file says which vocabulary each one's code is in.
"""

from __future__ import annotations

import csv
import logging
import os
from contextlib import closing
from typing import Any

from libs.db import pg_hook
from libs.storage_services import download_blob_to_tmp

DATA_DICTIONARY_CONTAINER = "data-dictionaries"

_DATA_DICTIONARY_QUERY = """
    SELECT dd.name
    FROM mapping_scanreport AS sr
    JOIN mapping_datadictionary AS dd ON dd.id = sr.data_dictionary_id
    WHERE sr.id = %(scan_report_id)s
"""

# Auto-mapping matches the data dictionary's code case-insensitively
# (find_standard_V_concepts: UPPER(vocabulary_id)), so it is resolved the same way
# to the vocabulary's own id, e.g. "icd10" -> "ICD10", "READ" -> "Read".
_VOCABULARIES_QUERY = """
    SELECT vocabulary_id, vocabulary_version
    FROM omop.vocabulary
    WHERE UPPER(vocabulary_id) = ANY(%(vocabulary_ids)s)
"""


class FieldVocabularyError(Exception):
    """The vocabularies of a scan report's V mappings can't be found."""


def parse_field_vocabularies(rows: list[dict[str, Any]]) -> dict[tuple[str, str], str]:
    """
    (table, field) -> vocabulary_id as written, from the data dictionary's rows
    with an empty value and a code (the same rows the API's
    StorageService.get_data_dictionary reads as its vocabulary dictionary).
    """
    vocabularies: dict[tuple[str, str], str] = {}
    for row in rows:
        row = {(k or "").replace("﻿", ""): v for k, v in row.items()}
        code = (row.get("code") or "").strip()
        if (row.get("value") or "") != "" or not code:
            continue
        vocabularies[(row.get("csv_file_name") or "", row.get("field_name") or "")] = (
            code
        )
    return vocabularies


def _data_dictionary_name(scan_report_id: int) -> str | None:
    result = pg_hook.get_first(
        _DATA_DICTIONARY_QUERY, parameters={"scan_report_id": scan_report_id}
    )
    return result[0] if result and result[0] else None


def _read_data_dictionary(blob_name: str) -> list[dict[str, Any]]:
    path = download_blob_to_tmp(
        container_name=DATA_DICTIONARY_CONTAINER, blob_name=blob_name
    )
    try:
        with open(path, encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))
    finally:
        os.remove(path)


def _resolve_vocabularies(
    vocabulary_ids: set[str],
) -> dict[str, tuple[str, str]]:
    """UPPER(vocabulary_id) -> (vocabulary_id, vocabulary_version or '')."""
    with closing(pg_hook.get_conn()) as conn, conn.cursor() as cursor:
        cursor.execute(
            _VOCABULARIES_QUERY,
            {"vocabulary_ids": sorted(v.upper() for v in vocabulary_ids)},
        )
        return {
            vocabulary_id.upper(): (vocabulary_id, version or "")
            for vocabulary_id, version in cursor.fetchall()
        }


def field_vocabularies(scan_report_id: int) -> dict[tuple[str, str], tuple[str, str]]:
    """
    (table name, field name) -> (OMOP vocabulary_id, vocabulary_version) for the
    fields the scan report's data dictionary gives a vocabulary. A vocabulary
    that isn't in omop.vocabulary is left out (auto-mapping can't have matched
    anything in it).

    Raises FieldVocabularyError if the scan report has no data dictionary.
    """
    blob_name = _data_dictionary_name(scan_report_id)
    if not blob_name:
        raise FieldVocabularyError(
            f"Scan report {scan_report_id} has vocabulary mappings but no data "
            "dictionary, which says which vocabulary their codes are in"
        )
    declared = parse_field_vocabularies(_read_data_dictionary(blob_name))
    if not declared:
        return {}
    resolved = _resolve_vocabularies(set(declared.values()))
    result = {}
    for key, code in declared.items():
        vocabulary = resolved.get(code.upper())
        if vocabulary:
            result[key] = vocabulary
        else:
            logging.warning(
                f"Data dictionary vocabulary {code!r} for {key[0]}.{key[1]} "
                "isn't in omop.vocabulary"
            )
    return result


def add_source_vocabularies(
    scan_report_id: int, rules: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """
    Give each vocabulary ("V") mapping rule of a value its field's
    source_vocabulary and source_vocabulary_version (the rules need source_table
    and source_field). Auto-mapping only makes V mappings for values; the data
    dictionary is only read when there are any.

    Raises FieldVocabularyError if a V rule's field has no vocabulary (e.g. the
    data dictionary was deleted or replaced), rather than publish its code
    without saying which vocabulary it's in.
    """
    v_rules = [
        r
        for r in rules
        if r.get("creation_type") == "V" and r.get("term_mapping_value") is not None
    ]
    if not v_rules:
        return rules
    vocabularies = field_vocabularies(scan_report_id)
    missing = set()
    for rule in v_rules:
        key = (rule.get("source_table") or "", rule.get("source_field") or "")
        if key not in vocabularies:
            missing.add(key)
            continue
        rule["source_vocabulary"], rule["source_vocabulary_version"] = vocabularies[key]
    if missing:
        fields = ", ".join(f"{t}.{f}" for t, f in sorted(missing))
        raise FieldVocabularyError(
            f"Scan report {scan_report_id} has vocabulary mappings in fields its "
            f"data dictionary gives no vocabulary for: {fields}"
        )
    return rules
