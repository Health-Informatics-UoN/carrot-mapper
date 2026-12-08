from io import StringIO
from unittest.mock import MagicMock, patch

from django.core.management import call_command
from django.db import DatabaseError
from django.test import SimpleTestCase


class TestOmopIndexCreationCommand(SimpleTestCase):
    def _mock_connection(self, fetchone_results):
        cursor = MagicMock()
        cursor.fetchone.side_effect = fetchone_results
        cm = MagicMock()
        cm.__enter__.return_value = cursor
        cm.__exit__.return_value = False
        mock_conn = MagicMock()
        mock_conn.cursor.return_value = cm
        return cursor, mock_conn

    def test_skips_when_table_missing_and_resets_timeouts(self):
        cursor, mock_conn = self._mock_connection([(None,)])
        out = StringIO()
        with patch(
            "mapping.management.commands.omop_index_creation.connection",
            mock_conn,
        ):
            call_command("omop_index_creation", stdout=out)

        assert "does not exist yet" in out.getvalue()
        executed = [c.args[0] for c in cursor.execute.call_args_list]
        assert "RESET statement_timeout" in executed
        assert "RESET lock_timeout" in executed

    def test_skips_when_advisory_lock_held_by_another_process(self):
        cursor, mock_conn = self._mock_connection([("omop.concept",), (False,)])
        out = StringIO()
        with patch(
            "mapping.management.commands.omop_index_creation.connection",
            mock_conn,
        ):
            call_command("omop_index_creation", stdout=out)

        assert "another process" in out.getvalue()
        executed = [c.args[0] for c in cursor.execute.call_args_list]
        assert not any("CREATE INDEX" in sql for sql in executed)
        assert not any("pg_advisory_unlock" in sql for sql in executed)
        assert "RESET statement_timeout" in executed
        assert "RESET lock_timeout" in executed

    def test_skips_when_valid_index_already_exists(self):
        cursor, mock_conn = self._mock_connection([("omop.concept",), (True,), (True,)])
        out = StringIO()
        with patch(
            "mapping.management.commands.omop_index_creation.connection",
            mock_conn,
        ):
            call_command("omop_index_creation", stdout=out)

        assert "already exists" in out.getvalue()
        executed = [c.args[0] for c in cursor.execute.call_args_list]
        assert not any("CREATE INDEX" in sql for sql in executed)
        assert any("pg_advisory_unlock" in sql for sql in executed)
        assert "RESET statement_timeout" in executed
        assert "RESET lock_timeout" in executed

    def test_recreates_invalid_index(self):
        cursor, mock_conn = self._mock_connection(
            [("omop.concept",), (True,), (False,)]
        )
        out = StringIO()
        with patch(
            "mapping.management.commands.omop_index_creation.connection",
            mock_conn,
        ):
            call_command("omop_index_creation", stdout=out)

        assert "invalid, recreating" in out.getvalue()
        assert "Created index" in out.getvalue()
        executed = [c.args[0] for c in cursor.execute.call_args_list]
        assert any(
            "DROP INDEX CONCURRENTLY IF EXISTS omop.idx_concept_lower_trim_name" in sql
            for sql in executed
        )
        assert any("CREATE INDEX IF NOT EXISTS" in sql for sql in executed)
        assert "ANALYZE omop.concept" in executed
        assert any("pg_advisory_unlock" in sql for sql in executed)

    def test_creates_missing_index_and_analyzes(self):
        cursor, mock_conn = self._mock_connection([("omop.concept",), (True,), None])
        out = StringIO()
        with patch(
            "mapping.management.commands.omop_index_creation.connection",
            mock_conn,
        ):
            call_command("omop_index_creation", stdout=out)

        assert "Created index idx_concept_lower_trim_name." in out.getvalue()
        executed = [c.args[0] for c in cursor.execute.call_args_list]
        assert any("CREATE INDEX IF NOT EXISTS" in sql for sql in executed)
        assert "ANALYZE omop.concept" in executed
        assert any("pg_advisory_unlock" in sql for sql in executed)
        assert "RESET statement_timeout" in executed
        assert "RESET lock_timeout" in executed

    def test_warns_and_does_not_fail_on_database_error(self):
        cursor, mock_conn = self._mock_connection([("omop.concept",), (True,), None])

        def execute_side_effect(sql, *args, **kwargs):
            if "CREATE INDEX" in sql:
                raise DatabaseError("canceling statement due to lock timeout")

        cursor.execute.side_effect = execute_side_effect
        out = StringIO()
        with patch(
            "mapping.management.commands.omop_index_creation.connection",
            mock_conn,
        ):
            call_command("omop_index_creation", stdout=out)

        assert "Could not create index" in out.getvalue()
        executed = [c.args[0] for c in cursor.execute.call_args_list]
        assert any("pg_advisory_unlock" in sql for sql in executed)
        assert "RESET statement_timeout" in executed
        assert "RESET lock_timeout" in executed
