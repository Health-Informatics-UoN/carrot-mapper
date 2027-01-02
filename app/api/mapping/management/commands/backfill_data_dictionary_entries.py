from django.core.management.base import BaseCommand, CommandError

from mapping.models import DataDictionary
from services.data_dictionary_service import store_data_dictionary_entries
from services.storage_service import StorageService


class Command(BaseCommand):
    help = (
        "Populate database data-dictionary rows from existing data-dictionary "
        "files in object storage."
    )

    def handle(self, *args, **options):
        storage = StorageService()
        processed = 0
        skipped = 0
        failures = []

        for dictionary in DataDictionary.objects.all().iterator():
            if dictionary.entries.exists():
                skipped += 1
                continue

            try:
                content = storage.get_file(
                    dictionary.name, "data-dictionaries"
                ).decode("utf-8-sig")
                row_count = store_data_dictionary_entries(dictionary, content)
                processed += 1
                self.stdout.write(
                    f"Backfilled data dictionary {dictionary.pk} "
                    f"({row_count} rows)"
                )
            except Exception as exc:
                failures.append((dictionary.pk, str(exc)))
                self.stderr.write(
                    self.style.ERROR(
                        f"Could not backfill data dictionary {dictionary.pk}: {exc}"
                    )
                )

        self.stdout.write(
            self.style.SUCCESS(
                f"Finished: {processed} backfilled, {skipped} already populated, "
                f"{len(failures)} failed."
            )
        )

        if failures:
            raise CommandError(
                "Some data dictionaries could not be backfilled. "
                "Resolve the reported storage or CSV errors and rerun the command."
            )
