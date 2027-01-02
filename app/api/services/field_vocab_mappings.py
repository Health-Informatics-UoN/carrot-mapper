import logging
from typing import List

from mapping.models import ScanReportField, ScanReportTable

from services.models import VocabularyMapping
from services.storage_service import StorageService

logger = logging.getLogger("test_table_mapping_logger")

storage_service = StorageService()


def get_field_vocab_mappings(
    data_dictionary_blob: str, table: ScanReportTable
) -> List[VocabularyMapping]:
    """
    Get field-vocab pair mappings for a table from the data dictionary.
    Args:
        data_dictionary_blob: Name of the data dictionary blob.
        table: Pre-fetched ScanReportTable instance to get mappings.
    Returns:
        List of vocabulary mappings containing:
        - sr_field_id: Scan report field ID
        - field_data_type: The field's data type (optional)
        - vocabulary_id: Assigned vocabulary ID (optional)
    Example:
        [{
            "sr_field_id": 123,
            "field_data_type": "string",
            "vocabulary_id": "LOINC"
        }]
    """
    try:
        # Prefer persisted rows. The blob remains a fallback for dictionaries
        # uploaded before the backfill command has been run.
        data_dictionary = table.scan_report.data_dictionary
        entries = (
            list(data_dictionary.entries.all()) if data_dictionary is not None else []
        )
        if entries:
            table_vocab = {
                entry.field_name: entry.code
                for entry in entries
                if entry.table_name == table.name and entry.code and not entry.value
            }
        else:
            _, vocab_dictionary, _ = storage_service.get_data_dictionary(
                data_dictionary_blob
            )
            table_vocab = (vocab_dictionary or {}).get(table.name, {})

        if not table_vocab:
            logger.info(f"No vocabulary mappings found for table {table.name}")
            return []

        # STEP: 3. Get all fields for the table
        fields = ScanReportField.objects.filter(
            scan_report_table=table.pk, name__in=table_vocab.keys()
        ).values("id", "name", "type_column")

        # STEP: 4. Build a mapping of field names to their IDs and data types
        field_info = {
            field["name"]: {"id": field["id"], "data_type": field["type_column"]}
            for field in fields
        }

        # STEP: 5. Build the output list
        output_list = [
            {
                "sr_field_id": field_info[field_name]["id"],
                "field_data_type": field_info[field_name]["data_type"],
                "vocabulary_id": vocab_id,
            }
            for field_name, vocab_id in table_vocab.items()
            if field_name in field_info
        ]

        logger.info(f"Vocabulary mappings output: {output_list}")
        return output_list

    except Exception as e:
        logger.error(
            f"Error fetching mappings for table {table.name} (ID: {table.pk})."
            f"DD blob: {data_dictionary_blob}. Error: {e}"
        )
        raise GetFieldVocabMappingError(f"Error fetching field-vocab mappings: {e}")


class GetFieldVocabMappingError(Exception):
    """Custom exception for errors in fetching field-vocab mappings."""

    pass
