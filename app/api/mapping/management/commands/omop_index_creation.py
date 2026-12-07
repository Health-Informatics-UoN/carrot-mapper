from django.core.management.base import BaseCommand
from django.db import connection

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
        with connection.cursor() as cursor:
            # Building an index on the full vocabulary can take longer than the
            # API's usual statement timeout; this is a one-off at startup.
            cursor.execute("SET statement_timeout = 0")
            for name, (table, columns) in OMOP_INDEXES.items():
                cursor.execute("SELECT to_regclass(%s)", [table])
                if cursor.fetchone()[0] is None:
                    self.stdout.write(
                        self.style.WARNING(
                            f"Table {table} does not exist yet, skipping index {name}."
                        )
                    )
                    continue
                cursor.execute("SELECT to_regclass(%s)", [f"omop.{name}"])
                if cursor.fetchone()[0] is not None:
                    self.stdout.write(f"Index {name} already exists.")
                    continue
                self.stdout.write(f"Creating index {name} on {table}...")
                cursor.execute(
                    f"CREATE INDEX IF NOT EXISTS {name} ON {table} {columns}"
                )
                cursor.execute(f"ANALYZE {table}")
                self.stdout.write(self.style.SUCCESS(f"Created index {name}."))
