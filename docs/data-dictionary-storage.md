# Database-backed data dictionaries

Carrot Mapper continues to retain each uploaded data-dictionary CSV in the
`data-dictionaries` object-storage container. It also stores the CSV rows in
the relational database, so API services and Airflow tasks can query the
dictionary without downloading the file.

## Stored row structure

The `mapping_datadictionaryentry` table stores one row for each non-empty CSV
record and links it to `mapping_datadictionary`.

| Column | Meaning |
| --- | --- |
| `data_dictionary_id` | Parent data dictionary |
| `row_number` | Original CSV row order (starting with the first data row) |
| `table_name` | `csv_file_name` from the CSV |
| `field_name` | Source field name |
| `code` | Vocabulary or source-value code |
| `value` | Value description |
| `domain` | Optional OMOP domain |

The original CSV remains available for download and as a compatibility fallback
for dictionaries that have not yet been backfilled.

## New uploads

After the upload serializer validates the CSV, the API stores its rows in
`mapping_datadictionaryentry` within the same database transaction that links
the data dictionary to the scan report. The original CSV is then uploaded to
object storage as before.

Auto-mapping services read vocabulary and domain assignments from the stored
rows. The scan-report processing DAG reads value descriptions from the
database when creating its temporary lookup table.

## Existing installations

Apply the Django migrations first, then run the backfill management command
from the API application directory:

```bash
python manage.py migrate
python manage.py backfill_data_dictionary_entries
```

The command reads each existing CSV from the `data-dictionaries` storage
container and creates database rows only for dictionaries that do not already
have rows. It can be rerun safely after a partial failure; dictionaries that
were populated successfully are skipped.

Keep the existing object-storage files. They are still used for downloads and
provide a fallback for older records until the backfill has completed.
