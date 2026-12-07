from django.core.management.base import BaseCommand
from django.db import DatabaseError, connection

# Indexes on the OMOP vocabulary tables that Carrot's queries need, beyond the
# standard OMOP CDM ones (which omop-lite creates). The vocabulary tables are
# not managed by Django, and are replaced whenever the vocabulary is reloaded,
# so these are (re)created at startup rather than in a migration.
OMOP_INDEXES = {
    # Auto-mapping matches source values to concepts by name, case-insensitively
    # (find_matched_concepts). Without this, every field mapped to a domain
    # seq-scans and sorts the whole concept table, which takes seconds per field.
    "idx_concept_lower_trim_name": (
        "omop.concept",
        "(LOWER(TRIM(concept_name)))",
    ),
}


class Command(BaseCommand):
    help = "Create the extra indexes Carrot needs on the OMOP vocabulary tables, if missing"

    def handle(self, *args, **kwargs):
        # These indexes only make queries faster, so this command never fails
        # startup: anything that stops an index being created is a warning.
        for name, (table, columns) in OMOP_INDEXES.items():
            try:
                self._create_index(name, table, columns)
            except DatabaseError as e:
                self.stdout.write(
                    self.style.WARNING(
                        f"Could not create index {name} on {table}, skipping: {str(e).strip().rstrip('.')}. "
                        "Carrot works without it, but some auto-mapping steps will be slower."
                    )
                )

    def _create_index(self, name, table, columns):
        with connection.cursor() as cursor:
            # Building an index on the full vocabulary can take longer than the
            # API's usual statement timeout; this is a one-off at startup.
            cursor.execute("SET statement_timeout = 0")
            # But don't hold up startup waiting for the table, e.g. while the
            # vocabulary is being loaded, or another instance is building it.
            cursor.execute("SET lock_timeout = '10s'")
            cursor.execute("SELECT to_regclass(%s)", [table])
            if cursor.fetchone()[0] is None:
                self.stdout.write(
                    self.style.WARNING(
                        f"Table {table} does not exist yet, skipping index {name}."
                    )
                )
                return
            cursor.execute("SELECT to_regclass(%s)", [f"omop.{name}"])
            if cursor.fetchone()[0] is not None:
                self.stdout.write(f"Index {name} already exists.")
                return
            self.stdout.write(f"Creating index {name} on {table}...")
            cursor.execute(f"CREATE INDEX IF NOT EXISTS {name} ON {table} {columns}")
            # Statistics on the new index's expression, so the planner uses it
            cursor.execute(f"ANALYZE {table}")
            self.stdout.write(self.style.SUCCESS(f"Created index {name}."))
