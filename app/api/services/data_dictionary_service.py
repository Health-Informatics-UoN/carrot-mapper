import csv
from io import StringIO

from django.db import transaction

from mapping.models import DataDictionary, DataDictionaryEntry


def store_data_dictionary_entries(
    data_dictionary: DataDictionary,
    content: str,
    batch_size: int = 1000,
) -> int:
    """
    Persist the rows of a validated data-dictionary CSV.

    The uploaded file is still kept in object storage. These rows provide a
    queryable representation for API and Airflow consumers.
    """
    if batch_size < 1:
        raise ValueError("batch_size must be greater than zero")

    reader = csv.DictReader(StringIO(content.lstrip("\ufeff")))
    required_headers = {"csv_file_name", "field_name", "code", "value"}
    if not reader.fieldnames or not required_headers.issubset(reader.fieldnames):
        raise ValueError(
            "Data dictionary must contain csv_file_name, field_name, code and value columns"
        )

    created_count = 0
    batch = []

    with transaction.atomic():
        for row_number, row in enumerate(reader, start=1):
            if row is None:
                continue

            table_name = row.get("csv_file_name") or ""
            field_name = row.get("field_name") or ""
            code = row.get("code") or ""
            value = row.get("value") or ""
            domain = row.get("domain") or ""

            # Ignore completely blank lines without changing the order of later rows.
            if not any((table_name, field_name, code, value, domain)):
                continue
            if not table_name or not field_name:
                raise ValueError(
                    f"Data dictionary row {row_number + 1} must include "
                    "csv_file_name and field_name"
                )

            batch.append(
                DataDictionaryEntry(
                    data_dictionary=data_dictionary,
                    row_number=row_number,
                    table_name=table_name,
                    field_name=field_name,
                    code=code,
                    value=value,
                    domain=domain,
                )
            )

            if len(batch) >= batch_size:
                DataDictionaryEntry.objects.bulk_create(batch, batch_size=batch_size)
                created_count += len(batch)
                batch.clear()

        if batch:
            DataDictionaryEntry.objects.bulk_create(batch, batch_size=batch_size)
            created_count += len(batch)

    return created_count
