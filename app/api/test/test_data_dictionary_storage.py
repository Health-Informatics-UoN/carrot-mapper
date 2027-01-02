from unittest.mock import patch

from django.db import IntegrityError, transaction
from django.test import TestCase

from mapping.models import (
    DataDictionary,
    DataDictionaryEntry,
    ScanReport,
    ScanReportField,
    ScanReportTable,
)
from services.data_dictionary_service import store_data_dictionary_entries
from services.field_domain_mappings import get_field_domain_mappings
from services.field_vocab_mappings import get_field_vocab_mappings


CSV_CONTENT = (
    "csv_file_name,field_name,code,value,domain\n"
    "person.csv,gender,Gender,,\n"
    "person.csv,drug_name,,,Drug\n"
    "person.csv,sex,M,Male,\n"
    "person.csv,sex,F,Female,\n"
)


class DataDictionaryStorageTests(TestCase):
    def test_store_data_dictionary_csv_rows(self):
        dictionary = DataDictionary.objects.create(name="dictionary.csv")

        count = store_data_dictionary_entries(dictionary, CSV_CONTENT)

        self.assertEqual(count, 4)
        entries = list(dictionary.entries.order_by("row_number"))
        self.assertEqual(
            [
                (
                    entry.row_number,
                    entry.table_name,
                    entry.field_name,
                    entry.code,
                    entry.value,
                    entry.domain,
                )
                for entry in entries
            ],
            [
                (1, "person.csv", "gender", "Gender", "", ""),
                (2, "person.csv", "drug_name", "", "", "Drug"),
                (3, "person.csv", "sex", "M", "Male", ""),
                (4, "person.csv", "sex", "F", "Female", ""),
            ],
        )

    def test_store_four_column_csv_without_domain(self):
        dictionary = DataDictionary.objects.create(name="legacy.csv")

        count = store_data_dictionary_entries(
            dictionary,
            "csv_file_name,field_name,code,value\nperson.csv,sex,M,Male\n",
        )

        self.assertEqual(count, 1)
        entry = dictionary.entries.get()
        self.assertEqual(entry.domain, "")

    def test_auto_mapping_services_read_persisted_rows(self):
        dictionary = DataDictionary.objects.create(name="dictionary.csv")
        scan_report = ScanReport.objects.create(
            name="scan-report.xlsx",
            dataset="test-dataset",
            data_dictionary=dictionary,
        )
        table = ScanReportTable.objects.create(
            scan_report=scan_report,
            name="person.csv",
        )
        gender_field = ScanReportField.objects.create(
            scan_report_table=table,
            name="gender",
            description_column="",
            type_column="VARCHAR",
        )
        drug_field = ScanReportField.objects.create(
            scan_report_table=table,
            name="drug_name",
            description_column="",
            type_column="VARCHAR",
        )
        store_data_dictionary_entries(dictionary, CSV_CONTENT)

        with (
            patch(
                "services.field_vocab_mappings.storage_service.get_data_dictionary"
            ) as read_vocab_blob,
            patch(
                "services.field_domain_mappings.storage_service.get_data_dictionary"
            ) as read_domain_blob,
        ):
            vocab = get_field_vocab_mappings(dictionary.name, table)
            domains = get_field_domain_mappings(dictionary.name, table)

        self.assertEqual(
            vocab,
            [
                {
                    "sr_field_id": gender_field.id,
                    "field_data_type": "VARCHAR",
                    "vocabulary_id": "Gender",
                }
            ],
        )
        self.assertEqual(
            domains,
            [
                {
                    "sr_field_id": drug_field.id,
                    "field_data_type": "VARCHAR",
                    "domain_id": "Drug",
                }
            ],
        )
        read_vocab_blob.assert_not_called()
        read_domain_blob.assert_not_called()

    def test_duplicate_row_numbers_are_rejected(self):
        dictionary = DataDictionary.objects.create(name="dictionary.csv")
        DataDictionaryEntry.objects.create(
            data_dictionary=dictionary,
            row_number=1,
            table_name="person.csv",
            field_name="gender",
            code="Gender",
        )

        with self.assertRaises(IntegrityError), transaction.atomic():
            DataDictionaryEntry.objects.create(
                data_dictionary=dictionary,
                row_number=1,
                table_name="person.csv",
                field_name="sex",
                code="Gender",
            )
