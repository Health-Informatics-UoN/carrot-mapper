import pytest
from libs.SR_processing.helpers import (
    get_unique_table_names,
    read_sheet_values,
    transform_scan_report_sheet_table,
)
from openpyxl import Workbook, load_workbook


def _two_pass_rows(sheet):
    """What the processing code did before read_sheet_values: size the sheet
    with calculate_dimension(force=True), then read it again with iter_rows."""
    sheet.reset_dimensions()
    sheet.calculate_dimension(force=True)
    return list(sheet.iter_rows(max_row=sheet.max_row, values_only=True))


def _save(tmp_path, rows_by_sheet, write_only=False):
    wb = Workbook(write_only=write_only)
    if not write_only:
        wb.remove(wb.active)
    for title, rows in rows_by_sheet.items():
        ws = wb.create_sheet(title)
        for row in rows:
            ws.append(row)
    path = tmp_path / "sr.xlsx"
    wb.save(path)
    return path


AWKWARD_SHEET = [
    ["a", "Frequency", "b", "Frequency"],
    ["x", 1, "y", 2],
    [],  # blank row in the middle
    ["z", 3],  # shorter than the header
    [None, None, None, None, None, "stray"],  # wider than the header
    ["w", 4, "v", 5],
    [],
    [],  # trailing blank rows
]


def test_read_sheet_values_matches_two_pass_read(tmp_path):
    for write_only in (False, True):
        path = _save(tmp_path, {"t": AWKWARD_SHEET}, write_only=write_only)
        old = _two_pass_rows(load_workbook(path, read_only=True)["t"])
        new = read_sheet_values(load_workbook(path, read_only=True)["t"])
        assert new == old


def test_read_sheet_values_empty_sheet_fails_as_before(tmp_path):
    # openpyxl's calculate_dimension(force=True) raises on a sheet with no cells,
    # which fails the upload; read_sheet_values must fail in the same way.
    path = _save(tmp_path, {"t": []})
    with pytest.raises(UnboundLocalError):
        _two_pass_rows(load_workbook(path, read_only=True)["t"])
    with pytest.raises(UnboundLocalError):
        read_sheet_values(load_workbook(path, read_only=True)["t"])


def test_transform_scan_report_sheet_table(tmp_path):
    path = _save(
        tmp_path,
        {
            "t": [
                ["﻿a", "Frequency", "b", "Frequency"],
                ["x", 1, "y", 2],
                ["z", 3, None, None],
                [None, None, None, None],
                ["after blank", 9, None, None],
            ]
        },
    )
    result = transform_scan_report_sheet_table(load_workbook(path, read_only=True)["t"])
    # Stops at the first blank row, and strips the BOM from the field names
    assert dict(result) == {"a": [("x", 1), ("z", 3)], "b": [("y", 2)]}


def test_get_unique_table_names(tmp_path):
    path = _save(
        tmp_path,
        {
            "Field Overview": [
                ["Table", "Field"],
                ["t1.csv", "f1"],
                ["t1.csv", "f2"],
                [],
                ["t2.csv", "f1"],
            ]
        },
    )
    ws = load_workbook(path, read_only=True)["Field Overview"]
    assert get_unique_table_names(ws) == ["t1.csv", "t2.csv"]


def test_transform_scan_report_sheet_table_odd_header_width(tmp_path):
    path = _save(
        tmp_path,
        {
            "t": [
                ["a", "Frequency", "b"],
                ["x", 1, "y"],
            ]
        },
    )
    result = transform_scan_report_sheet_table(load_workbook(path, read_only=True)["t"])
    assert dict(result) == {"a": [("x", 1)], "b": [("y", None)]}
