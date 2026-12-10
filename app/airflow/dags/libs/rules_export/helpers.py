"""
Small helpers shared by the rules export modules. Like ``formats``, there is no
Airflow / database code here.
"""

from __future__ import annotations

from typing import Any


def clean_name(name: Any) -> str:
    """
    A source table or field name without the BOM that Excel-saved scan reports
    can leave on the first one.
    """
    return str(name).replace("﻿", "")


def parse_constant(omop_field: str, value: str) -> int | str:
    """
    The fixed value of a table-level field mapping, as exported: a number for
    concept id fields, text for everything else.
    """
    return int(value) if omop_field.endswith("_concept_id") else value
