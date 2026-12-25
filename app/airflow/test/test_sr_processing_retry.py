"""
Retries of the scan_report_processing tasks.

The tests using the ``conn`` fixture need a real Postgres database with the API's
migrations applied, and are skipped unless REGISTRY_IMPORT_TEST_DATABASE_URL is set
(the same database as test_registry_import_db.py). Each creates its own scan report
and deletes it afterwards; nothing else in the database is touched.
"""

import os
import re
import shutil
import uuid
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace

import psycopg
import pytest
from libs.db import pg_hook
from libs.queries import (
    create_fields_query,
    create_values_query,
    existing_fields_query,
    existing_tables_query,
)
from libs.SR_processing import core, db_services
from openpyxl import Workbook

DATABASE_URL = os.getenv("REGISTRY_IMPORT_TEST_DATABASE_URL")
if DATABASE_URL:
    # libs.db's pg_hook reads its connection from this variable when it connects.
    os.environ.setdefault(
        "AIRFLOW_CONN_POSTGRES_DB_CONN",
        DATABASE_URL.replace("postgresql://", "postgres://", 1),
    )

# Sheet name -> its rows. empty.csv is a table WhiteRabbit couldn't read.
SHEETS = {
    "demographics.csv": [
        ("sex", "Frequency", "age", "Frequency"),
        ("F", 3, "40", 2),
        ("M", 1, "41", 2),
    ],
    "empty.csv": [("note", "Frequency")],
    "visits.csv": [("ward", "Frequency"), ("A", 5)],
}
EXPECTED_FIELDS = [
    ("demographics.csv", "sex"),
    ("demographics.csv", "age"),
    ("empty.csv", "note"),
    ("visits.csv", "ward"),
]
EXPECTED_VALUES = [
    ("demographics.csv", "age", "40", 2, None),
    ("demographics.csv", "age", "41", 2, None),
    ("demographics.csv", "sex", "F", 3, "Female"),
    ("demographics.csv", "sex", "M", 1, "Male"),
    ("visits.csv", "ward", "A", 5, None),
]


def set_params(monkeypatch, scan_report_id: int) -> None:
    params = {
        "scan_report_id": scan_report_id,
        "scan_report_blob": "scan_report.xlsx",
        "data_dictionary_blob": "dictionary.csv",
    }
    monkeypatch.setattr(core, "pull_validated_params", lambda *_: params)


@pytest.fixture
def uploaded_files(tmp_path, monkeypatch):
    """The scan report and data dictionary, served from disk."""
    workbook = Workbook()
    overview = workbook.active
    overview.append(("Table", "Field", "Description", "Type"))
    for table, field in EXPECTED_FIELDS:
        overview.append((table, field, "", "VARCHAR"))
    for name, rows in SHEETS.items():
        sheet = workbook.create_sheet(name)
        for row in rows:
            sheet.append(row)
    workbook.save(tmp_path / "scan_report.xlsx")
    (tmp_path / "dictionary.csv").write_text(
        "csv_file_name,field_name,code,value\n"
        "demographics.csv,sex,F,Female\n"
        "demographics.csv,sex,M,Male\n"
    )

    def download(container_name: str, blob_name: str) -> Path:
        # The tasks delete the file they downloaded, so give them a copy
        return Path(shutil.copy(tmp_path / blob_name, tmp_path / f"tmp_{blob_name}"))

    monkeypatch.setattr(core, "download_blob_to_tmp", download)


@pytest.fixture
def database(mocker, uploaded_files, monkeypatch):
    """A mocked database, where scan report 1 has the given tables and fields."""
    set_params(monkeypatch, 1)
    mocker.patch.object(pg_hook, "get_conn")
    db = SimpleNamespace(tables=[], fields=[], run=mocker.patch.object(pg_hook, "run"))
    new_ids = iter(range(100, 200))

    def get_records(sql, parameters):
        if sql == existing_tables_query:
            return db.tables
        if sql == existing_fields_query:
            return db.fields
        assert "INSERT INTO mapping_scanreporttable" in sql
        db.inserted_tables.append(parameters["table_name"])
        return [(next(new_ids),)]

    db.inserted_tables = []
    mocker.patch.object(pg_hook, "get_records", side_effect=get_records)
    db.parameters = lambda query: [
        call.kwargs["parameters"]
        for call in db.run.call_args_list
        if call.args[0] == query
    ]
    return db


def test_first_attempt_creates_everything(database):
    core.process_and_create_scan_report_entries()

    assert database.inserted_tables == list(SHEETS)
    assert [p["name"] for p in database.parameters(create_fields_query)] == [
        field for _, field in EXPECTED_FIELDS
    ]
    assert [p["table_name"] for p in database.parameters(create_values_query)] == list(
        SHEETS
    )


def test_retry_skips_tables_fields_and_values_that_exist(database):
    database.tables = [("demographics.csv", 7, True), ("empty.csv", 8, False)]
    database.fields = [(7, "sex"), (7, "age")]

    core.process_and_create_scan_report_entries()

    assert database.inserted_tables == ["visits.csv"]
    assert [
        (p["scan_report_table_id"], p["name"])
        for p in database.parameters(create_fields_query)
    ] == [(8, "note"), (100, "ward")]
    assert [p["table_id"] for p in database.parameters(create_values_query)] == [8, 100]


def test_failure_keeps_the_data_dictionary_for_the_retry(database):
    """The retry can't recreate it: an earlier task did, and won't run again."""

    def fail_on_values(sql, **_):
        if sql == create_values_query:
            raise RuntimeError("connection lost")

    database.run.side_effect = fail_on_values

    with pytest.raises(RuntimeError):
        core.process_and_create_scan_report_entries()

    assert not [
        call
        for call in database.run.call_args_list
        if "DROP TABLE IF EXISTS temp_data_dictionary" in call.args[0]
    ]


@pytest.mark.parametrize("existing, missing", [(0, 2), (1, 1), (2, 0)])
def test_field_listed_twice_is_created_twice(database, existing, missing):
    worksheet = Workbook().active
    worksheet.append(("Table", "Field", "Description", "Type"))
    worksheet.append(("visits.csv", "ward", "", "VARCHAR"))
    worksheet.append(("visits.csv", "ward", "", "VARCHAR"))
    database.fields = [(7, "ward")] * existing

    db_services.create_field_entries(worksheet, [("visits.csv", 7)])

    assert len(database.parameters(create_fields_query)) == missing


@pytest.fixture
def conn():
    if not DATABASE_URL:
        pytest.skip("REGISTRY_IMPORT_TEST_DATABASE_URL is not set")
    with closing(psycopg.connect(DATABASE_URL, autocommit=True)) as connection:
        yield connection


@pytest.fixture
def scan_report_id(conn, uploaded_files, monkeypatch):
    """A new scan report in the database."""
    report_id = conn.execute(
        """
        INSERT INTO mapping_scanreport
            (name, dataset, hidden, visibility, uuid, created_at, updated_at)
        VALUES ('scan_report.xlsx', 'retry test', FALSE, 'PUBLIC', %s, NOW(), NOW())
        RETURNING id
        """,
        (uuid.uuid4(),),
    ).fetchone()[0]
    set_params(monkeypatch, report_id)
    yield report_id

    tables = "SELECT id FROM mapping_scanreporttable WHERE scan_report_id = %s"
    fields = f"SELECT id FROM mapping_scanreportfield WHERE scan_report_table_id IN ({tables})"
    for (table_id,) in conn.execute(tables, (report_id,)).fetchall():
        conn.execute(f"DROP TABLE IF EXISTS temp_field_values_{table_id}")
    conn.execute(f"DROP TABLE IF EXISTS temp_data_dictionary_{report_id}")
    for statement in (
        f"DELETE FROM mapping_scanreportvalue WHERE scan_report_field_id IN ({fields})",
        f"DELETE FROM mapping_scanreportfield WHERE scan_report_table_id IN ({tables})",
        "DELETE FROM mapping_scanreporttable WHERE scan_report_id = %s",
        "DELETE FROM mapping_scanreport WHERE id = %s",
    ):
        conn.execute(statement, (report_id,))


@pytest.fixture
def fail_once(monkeypatch):
    """Make the nth pg_hook.run() whose SQL matches a pattern fail, once."""

    def arm(pattern: str, nth: int) -> None:
        run = pg_hook.run
        seen = 0

        # get_records() goes through run() too
        def run_or_fail(sql, *args, **kwargs):
            nonlocal seen
            if re.search(pattern, sql):
                seen += 1
                if seen == nth:
                    raise RuntimeError("connection lost")
            return run(sql, *args, **kwargs)

        monkeypatch.setattr(pg_hook, "run", run_or_fail)

    return arm


def temp_tables(conn, scan_report_id: int) -> list[str]:
    """The scan report's temporary tables that exist."""
    table_ids = conn.execute(
        "SELECT id FROM mapping_scanreporttable WHERE scan_report_id = %s",
        (scan_report_id,),
    ).fetchall()
    names = [
        f"temp_data_dictionary_{scan_report_id}",
        *(f"temp_field_values_{table_id}" for (table_id,) in table_ids),
    ]
    return [
        name
        for name in names
        if conn.execute("SELECT to_regclass(%s)", (name,)).fetchone()[0]
    ]


def assert_processed_once(conn, scan_report_id: int) -> None:
    tables = conn.execute(
        "SELECT name FROM mapping_scanreporttable WHERE scan_report_id = %s ORDER BY id",
        (scan_report_id,),
    ).fetchall()
    assert [name for (name,) in tables] == list(SHEETS)
    assert (
        conn.execute(
            """
            SELECT t.name, f.name
            FROM mapping_scanreportfield f
            JOIN mapping_scanreporttable t ON t.id = f.scan_report_table_id
            WHERE t.scan_report_id = %s ORDER BY f.id
            """,
            (scan_report_id,),
        ).fetchall()
        == EXPECTED_FIELDS
    )
    assert (
        conn.execute(
            """
            SELECT t.name, f.name, v.value, v.frequency, v.value_description
            FROM mapping_scanreportvalue v
            JOIN mapping_scanreportfield f ON f.id = v.scan_report_field_id
            JOIN mapping_scanreporttable t ON t.id = f.scan_report_table_id
            WHERE t.scan_report_id = %s ORDER BY 1, 2, 3
            """,
            (scan_report_id,),
        ).fetchall()
        == EXPECTED_VALUES
    )
    assert conn.execute(
        """
        SELECT s.value FROM mapping_scanreport r
        JOIN mapping_uploadstatus s ON s.id = r.upload_status_id WHERE r.id = %s
        """,
        (scan_report_id,),
    ).fetchone() == ("COMPLETE",)
    assert temp_tables(conn, scan_report_id) == []


@pytest.mark.parametrize(
    "pattern, nth",
    [
        pytest.param("INSERT INTO mapping_scanreporttable", 2, id="second table"),
        pytest.param("CREATE TABLE IF NOT EXISTS temp_field", 2, id="temp table"),
        pytest.param("INSERT INTO mapping_scanreportfield", 2, id="second field"),
        pytest.param("INSERT INTO mapping_scanreportvalue", 1, id="first values"),
        pytest.param("INSERT INTO mapping_scanreportvalue", 3, id="last values"),
        pytest.param(r"^DROP TABLE IF EXISTS temp_field_values_\d", 2, id="clean up"),
        pytest.param("UPDATE mapping_scanreport", 1, id="job status"),
    ],
)
def test_retry_after_failing_part_way(conn, scan_report_id, fail_once, pattern, nth):
    core.process_data_dictionary()
    fail_once(pattern, nth)
    with pytest.raises((RuntimeError, ValueError)):
        core.process_and_create_scan_report_entries()

    core.process_and_create_scan_report_entries()

    assert_processed_once(conn, scan_report_id)


def test_retry_after_the_worker_was_killed(conn, scan_report_id, monkeypatch):
    """Nothing gets to clean up, so filled temp tables are still there."""

    class Killed(BaseException):
        pass

    def kill(*_):
        raise Killed

    core.process_data_dictionary()
    with monkeypatch.context() as patch:
        patch.setattr(core, "create_field_entries", kill)
        with pytest.raises(Killed):
            core.process_and_create_scan_report_entries()

    core.process_and_create_scan_report_entries()

    assert_processed_once(conn, scan_report_id)


def test_data_dictionary_task_can_be_retried(conn, scan_report_id, monkeypatch):
    download = core.download_blob_to_tmp

    def fail(**_):
        raise RuntimeError("storage is down")

    monkeypatch.setattr(core, "download_blob_to_tmp", fail)
    with pytest.raises(RuntimeError):
        core.process_data_dictionary()

    monkeypatch.setattr(core, "download_blob_to_tmp", download)
    core.process_data_dictionary()
    core.process_and_create_scan_report_entries()

    assert_processed_once(conn, scan_report_id)


def test_temp_tables_are_deleted_when_the_retries_run_out(
    conn, scan_report_id, monkeypatch
):
    def fail(*_):
        raise RuntimeError("connection lost")

    core.process_data_dictionary()
    monkeypatch.setattr(core, "create_field_entries", fail)
    for _ in range(4):
        with pytest.raises(RuntimeError):
            core.process_and_create_scan_report_entries()
    assert len(temp_tables(conn, scan_report_id)) == 1 + len(SHEETS)

    monkeypatch.setattr(db_services, "TEMP_TABLE_CLEANUP_DELAY", 0)
    db_services.handle_failure_and_cleanup_temp_tables(
        {"dag_run": SimpleNamespace(conf={"scan_report_id": scan_report_id})}
    )

    assert temp_tables(conn, scan_report_id) == []
