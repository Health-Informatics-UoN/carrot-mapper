import csv
from collections import Counter, defaultdict
from datetime import date
from io import BytesIO, StringIO

import openpyxl  # type: ignore
from config.settings import DATA_UPLOAD_MAX_MEMORY_SIZE
from data.models import Concept, Vocabulary
from datasets.serializers import DatasetSerializer
from django.contrib.auth.models import User
from django.db import transaction
from drf_dynamic_fields import DynamicFieldsMixin  # type: ignore
from mapping.models import (
    Dataset,
    MappingRecommendation,
    MappingStatus,
    NlpDerivedRecordExclusion,
    NlpLinkSettings,
    OmopField,
    ScanReport,
    ScanReportConcept,
    ScanReportField,
    ScanReportTable,
    ScanReportTableFieldMapping,
    ScanReportValue,
    TableRole,
    UploadStatus,
    VisibilityChoices,
)
from mapping.permissions import has_editorship, is_admin, is_az_function_user
from openpyxl.workbook.workbook import Workbook  # type: ignore
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ParseError, PermissionDenied
from services.column_uses import value_mapping_conflict
from services.rules import delete_mapping_rules
from services.rules_export import analyse_concepts
from services.table_field_mappings import (
    ROLE_OMOP_TABLE,
    TERM_CONCEPT_FIELD,
    allowed_fields,
)
from users.serializers import UserSerializer

from api.logger import logger


class ConceptSerializerV2(serializers.ModelSerializer):
    class Meta:
        """
        Serializer for the Concept model.

        Serializes the concept_id, concept_name, and
        concept_code fields.

        Args:
            model (Concept): The model to be serialized.

            fields (list): The fields to be included in
            the serialized output.
        """

        model = Concept
        fields = ["concept_id", "concept_name", "concept_code"]


class ConceptSerializerV3(DynamicFieldsMixin, serializers.ModelSerializer):
    class Meta:
        model = Concept
        fields = [
            "concept_id",
            "concept_name",
            "concept_code",
            "domain_id",
            "vocabulary_id",
            "concept_class_id",
            "standard_concept",
            "valid_start_date",
            "valid_end_date",
            "invalid_reason",
        ]


class VocabularySerializer(DynamicFieldsMixin, serializers.ModelSerializer):
    class Meta:
        model = Vocabulary
        fields = "__all__"


class UploadStatusSerializer(serializers.ModelSerializer):
    """
    Serializer for the UploadStatus model.

    Serializes the value field.
    """

    class Meta:
        model = UploadStatus
        fields = ["value"]


class MappingStatusSerializer(serializers.ModelSerializer):
    """
    Serializer for the MappingStatus model.

    Serializes the value field.

    Args:
        model (MappingStatus): The model to be serialized.

        fields (list): The fields to be included in
        the serialized output.
    """

    class Meta:
        model = MappingStatus
        fields = ["value"]


class ScanReportViewSerializerV2(DynamicFieldsMixin, serializers.ModelSerializer):
    """
    Serializer for the ScanReportViewV2, for version 2.
    Args:
        self: The instance of the class.
        data: The data to be validated.
    Returns:
        dict: The validated data for the scan report.
    Raises:
        serializers.ValidationError: If the request context is missing.
        PermissionDenied: If the user does not have the required permissions.
        NotFound: If the parent dataset is not found.
    """

    author = UserSerializer(read_only=True)
    viewers = UserSerializer(many=True, read_only=True)
    editors = UserSerializer(many=True, read_only=True)
    parent_dataset = DatasetSerializer(read_only=True)
    data_partner = serializers.SerializerMethodField()
    mapping_status = MappingStatusSerializer()
    upload_status = UploadStatusSerializer(read_only=True)

    class Meta:
        model = ScanReport
        fields = (
            "id",
            "name",
            "dataset",
            "description",
            "parent_dataset",
            "data_partner",
            "mapping_status",
            "upload_status",
            "upload_status_details",
            "created_at",
            "hidden",
            "author",
            "viewers",
            "editors",
            "visibility",
        )

    def get_data_partner(self, obj):
        return (
            obj.parent_dataset.data_partner.name
            if obj.parent_dataset.data_partner
            else None
        )


class ScanReportFilesSerializer(DynamicFieldsMixin, serializers.ModelSerializer):
    """
    Serializer for handling file uploads related to ScanReports.

    Validates the scan report and data dictionary files.

    Args:
        scan_report_file (FileField): The scan report file to be uploaded.
        data_dictionary_file (FileField): The data dictionary file to be uploaded.

    Raises:
        ParseError: If the file formats are incorrect or if the data dictionary
                    does not meet the required specifications.

        PermissionDenied: If the user does not have the required permissions.

        NotFound: If the parent dataset is not found.

    Returns:
        scan_report_file (FileField): The validated scan report file.
        data_dictionary_file (FileField): The validated data dictionary file.
    """

    scan_report_file = serializers.FileField(write_only=True, required=False)
    data_dictionary_file = serializers.FileField(
        write_only=True, required=False, allow_empty_file=True
    )

    class Meta:
        model = ScanReport
        fields = (
            "scan_report_file",
            "data_dictionary_file",
        )

    def validate_data_dictionary_file(self, value):
        """
        Validates the data dictionary file to ensure it is
        in CSV format and performs consistency checks.

        Args:
            value: The uploaded data dictionary file.

        Returns:
            The validated data dictionary file.
        """
        data_dictionary = value

        if str(data_dictionary) == "undefined":
            return data_dictionary

        if not str(data_dictionary).endswith(".csv"):
            raise ParseError(
                "You have attempted to upload a data dictionary "
                "which is not in CSV format. "
                "Please upload a .csv file."
            )

        # Validate Data dictionary size before attempting to upload it
        if data_dictionary.size > DATA_UPLOAD_MAX_MEMORY_SIZE:
            raise ParseError(
                f"Please upload a smaller Data dictionary. The maximum size of a Data dictionary is {DATA_UPLOAD_MAX_MEMORY_SIZE / 1024 / 1024} MB"
            )

        # Read the file once
        decoded = data_dictionary.read().decode("utf-8-sig")
        csv_reader = csv.reader(StringIO(decoded))

        errors = []

        csv_file_names = set()
        logger.info("Collecting CSV file names from the data dictionary...")

        # Check first line for correct headers to columns. The 5th "domain" column is
        # optional: it lets a field-level (empty "value") row specify the OMOP domain
        # to auto-match source terms against.
        header_line = next(csv_reader)
        has_domain_column = header_line == [
            "csv_file_name",
            "field_name",
            "code",
            "value",
            "domain",
        ]
        if (
            header_line
            != [
                "csv_file_name",
                "field_name",
                "code",
                "value",
            ]
            and not has_domain_column
        ):
            raise ParseError(
                f"Dictionary file has incorrect first line. "
                f"It must be ['csv_file_name', "
                f"'field_name', 'code', 'value'] or ['csv_file_name', "
                f"'field_name', 'code', 'value', 'domain'], but you "
                f"supplied {header_line}. If this error is "
                f"showing extra elements, this indicates "
                f"that another line has more elements than the header, "
                f"which will need to be corrected."
            )

        # Check all rows have either 3 or 4 non-empty elements (or up to 5 when the
        # "domain" column is present), and only the 4th and 5th can be empty.
        # Start from 2 because we want to use 1-indexing _and_ skip the first row which was
        # processed above.
        valid_row_lengths = [3, 4, 5] if has_domain_column else [3, 4]
        for line_no, line in enumerate(csv_reader, start=2):
            line_length_nonempty = len([element for element in line if element != ""])
            if line_length_nonempty not in valid_row_lengths:
                errors.append(
                    ParseError(
                        f"Dictionary has "
                        f"{line_length_nonempty} "
                        f"values in line {line_no} ({line}). "
                        f"All lines must "
                        f"have {' or '.join(str(n) for n in valid_row_lengths)} entries."
                    )
                )
            # Check for whether any of the required leading elements are empty.
            # csv_file_name and field_name are always required. "code" (3rd column) is
            # also always required, unless the domain column is present - a domain-only
            # field-level row (e.g. "table1,field1,,,Drug") doesn't need a vocab code.
            required_nonempty_prefix = 2 if has_domain_column else 3
            for element_no, element in enumerate(
                line[:required_nonempty_prefix], start=1
            ):
                if element == "":
                    errors.append(
                        ParseError(
                            f"Dictionary has an empty element "
                            f"in column {element_no} in line "
                            f"{line_no}. "
                            f"Only the 4th element in any line "
                            f"may be empty."
                        )
                    )

            # Collect csv_file_name if line exists
            if line and len(line) > 0:
                csv_file_names.add(line[0].strip())

        # Checking for mismatches between csv_file_name entries and expected table names:
        logger.info("Checking for matching table names of DD and SR.")

        if not hasattr(self, "sr_table_names") or not csv_file_names:
            missing = (
                "Scan Report table names"
                if not hasattr(self, "sr_table_names")
                else "CSV file names"
            )
            logger.error(f"{missing} are missing for validation.")
            raise ValueError(f"{missing} are required for validation.")

        # Validate each csv_name against sr_table_names
        for csv_name in csv_file_names:
            if csv_name not in self.sr_table_names:
                errors.append(
                    ParseError(
                        f"'{csv_name}' in the column 'csv_file_name' in the Data Dictionary does not match any table name in the Scan Report. Hint: Make sure the extension '.csv' is included"
                        f"Available table names/CSV file names: {', '.join(sorted(self.sr_table_names))}"
                    )
                )

        # Validates the structure and content of an uploaded data dictionary CSV file.
        # This scripts checks if there are multiple records in the data dictionary with
        # the same 'csv_file_name' and 'field_name' but empty 'value'.

        if not errors:
            dd_reader = csv.DictReader(StringIO(decoded))
            field_groups = defaultdict(list)

            for record in dd_reader:
                key = (record["csv_file_name"], record["field_name"])
                field_groups[key].append(record)

            for (csv_file, field_name), records in field_groups.items():
                if len(records) > 1:
                    empty_value_count = sum(
                        1 for record in records if not record["value"]
                    )
                    if empty_value_count > 1:
                        errors.append(
                            ParseError(
                                f"Found {empty_value_count} empty 'value' mappings for "
                                f"field '{field_name}' in file '{csv_file}'. "
                                "One field in one table can only receive one vocab ID."
                            )
                        )

        if errors:
            raise ParseError(errors)

        logger.info("Data dictionary file is valid and ready for upload.")
        data_dictionary.seek(0)

        return data_dictionary

    def run_fast_consistency_checks(self, wb: Workbook):
        """
        This function performs a series of consistency checks
        on the provided Excel workbook.

        The checks are designed to quickly identify and provide
        feedback on common data issues, enabling the
        user to correct them.

        If any of these checks fail, one or a list of ParseError
        will be raised with a message detailing the issue.

        Args:
            wb (Workbook): The Excel workbook to check.

        Returns:
            True if all checks pass.

        Raises:
            ParseError: Validation checks have failed.
        """
        errors = []
        # Get the first sheet 'Field Overview'
        fo_ws = wb.worksheets[0]

        # Grab the scan report columns from the first worksheet
        # Define what the column headings should be
        source_headers = [header.value for header in fo_ws[1]]

        expected_headers = [
            "Table",
            "Field",
            "Description",
            "Type",
            "Max length",
            "N rows",
            "N rows checked",
            "Fraction empty",
            "N unique values",
            "Fraction unique",
        ]

        # Check if source headers match the expected headers. Allow unexpected
        # headers after these. This means old Scan Reports with Flag and Classification
        # columns will be handled cleanly.
        if not source_headers[:10] == expected_headers:
            errors.append(
                ParseError(
                    f"Please check the following columns exist "
                    f"in the Scan Report (Field Overview sheet) "
                    f"in this order: "
                    f"Table, Field, Description, Type, "
                    f"Max length, N rows, N rows checked, "
                    f"Fraction empty, N unique values, "
                    f"Fraction unique. "
                    f"You provided \n{source_headers[:10]}"
                )
            )
            raise ParseError(errors)

        # Check tables are correctly separated in FO - a single empty line between each
        # table
        cell_above = fo_ws["A"][1]
        for cell in fo_ws["A"][1:]:
            if (
                cell.value != cell_above.value
                and (cell.value != "" and cell.value is not None)
                and (cell_above.value != "" and cell_above.value is not None)
            ) or (cell.value == "" and cell_above.value == ""):
                errors.append(
                    ParseError(
                        f"At the cell with value {cell.value}, tables in Field Overview "
                        f"table are not correctly separated by "
                        f"a single line. "
                        f"Note: There should be no separator "
                        f"line between the header row and the "
                        f"first row of the first table."
                    )
                )
            cell_above = cell

        if errors:
            raise ParseError(errors)

        # Now that we're happy that the FO sheet is correctly formatted, we can move
        # on to comparing its contents to the sheets

        # Check tables in FO match supplied sheets
        table_names = set(
            cell.value
            for cell in fo_ws["A"][1:]
            if (cell.value != "" and cell.value is not None)
        )
        # Drop "Table Overview" and "_" sheetnames if present, as these are never used.
        table_names.difference_update(["Table Overview", "_"])

        # "Field Overview" is the only required sheet that is not a table name.
        expected_sheetnames = list(table_names) + ["Field Overview"]

        # Get names of sheet from workbook
        actual_sheetnames = set(wb.sheetnames)
        # Drop "Table Overview" and "_" sheetnames if present, as these are never used.
        actual_sheetnames.difference_update(["Table Overview", "_"])

        if sorted(actual_sheetnames) != sorted(expected_sheetnames):
            sheets_only = set(actual_sheetnames).difference(expected_sheetnames)
            fo_only = set(expected_sheetnames).difference(actual_sheetnames)
            errors.append(
                ParseError(
                    "Tables in Field Overview sheet do not match the sheets supplied."
                )
            )
            if sheets_only:
                errors.append(
                    ParseError(
                        f"{sheets_only} are sheets that do not "
                        f"have matching entries in first column "
                        f"of the Field Overview sheet. "
                    )
                )
            if fo_only:
                errors.append(
                    ParseError(
                        f"{fo_only} are table names in first "
                        f"column of Field Overview sheet but do "
                        f"not have matching sheets supplied."
                    )
                )

        if errors:
            raise ParseError(errors)

        # Loop over the rows, and for each table, once we reach the end of the table,
        # compare the fields provided with the fields in the associated sheet
        current_table_fields = []
        current_table_name = None
        last_value = None
        for row in fo_ws.iter_rows(min_row=2):
            # Loop over rows, collecting all fields in each table in turn
            if row[0].value == "" or row[0].value is None:
                # We're at the end of the table, so process
                # Firstly, check that we're not two empty lines in a row - if so,
                # then we're beyond the last true value and iter_rows is just giving
                # us spurious rows. Abort early.
                if last_value == "" or last_value is None:
                    break
                # Get all field names from the associated sheet, by grabbing the first
                # row, and then grabbing every second column value (because the
                # alternate columns should be 'Frequency'
                table_sheet_fields = [
                    cell.value for cell in next(wb[current_table_name].rows)
                ][::2]

                # Check for multiple columns in a single sheet with the same name
                count_table_sheet_fields = Counter(table_sheet_fields)
                for field in count_table_sheet_fields:
                    if count_table_sheet_fields[field] > 1:
                        errors.append(
                            ParseError(
                                f"Sheet '{current_table_name}' "
                                f"contains more than one field "
                                f"with the name '{field}'. "
                                f"Field names must be unique "
                                f"within a table."
                            )
                        )

                # Check for multiple fields with the same name associated to a single
                # table in the Field Overview sheet
                count_current_table_fields = Counter(current_table_fields)
                for field in count_current_table_fields:
                    if count_current_table_fields[field] > 1:
                        errors.append(
                            ParseError(
                                f"Field Overview sheet contains "
                                f"more than one field with the "
                                f"name '{field}' against the "
                                f"table '{current_table_name}'. "
                                f"Field names must be unique "
                                f"within a table."
                            )
                        )

                # Check for any fields that are in only one of the Field Overview and
                # the associated sheet
                if sorted(table_sheet_fields) != sorted(current_table_fields):
                    sheet_only = set(table_sheet_fields).difference(
                        current_table_fields
                    )
                    fo_only = set(current_table_fields).difference(table_sheet_fields)
                    errors.append(
                        ParseError(
                            f"Fields in Field Overview against "
                            f"table {current_table_name} do not "
                            f"match fields in the associated "
                            f"sheet. "
                        )
                    )
                    if sheet_only:
                        errors.append(
                            ParseError(
                                f"{sheet_only} exist in the "
                                f"'{current_table_name}' sheet "
                                f"but there are no matching "
                                f"entries in the second column "
                                f"of the Field Overview sheet "
                                f"in the rows associated to the "
                                f"table '{current_table_name}'. "
                                f""
                            )
                        )
                    if fo_only:
                        errors.append(
                            ParseError(
                                f"{fo_only} exist in second "
                                f"column of Field Over"
                                f"view sheet against the table "
                                f"'{current_table_name}' but "
                                f"there are no matching column "
                                f"names in the associated sheet "
                                f"'{current_table_name}'."
                            )
                        )

                # Reset the list of fields associated to this table as we iterate down
                # the FO sheet.
                current_table_fields = []
            else:
                # Update current list of field names and the current table name - we can
                # trust the table name not to change in this case due to the earlier
                # check for empty lines between tables in the FO sheet.
                current_table_fields.append(row[1].value)
                current_table_name = row[0].value

            last_value = row[0].value

        if errors:
            raise ParseError(errors)

        return True, table_names

    def validate_scan_report_file(self, value):
        """
        Validates the scan report file to ensure it is
        in XLSX format and performs consistency checks.

        Args:
            value: The uploaded scan report file.

        Returns:
            The validated scan report file.

        Raises:
            ParseError: If the file is not in XLSX format
            or if any consistency checks fail.
        """
        scan_report = value

        if not str(scan_report).endswith(".xlsx"):
            raise ParseError(
                "You have attempted to upload a scan report which "
                "is not in XLSX format. Please upload a .xlsx file."
            )
        # Validate Scan report size before attempting to upload it
        if scan_report.size > DATA_UPLOAD_MAX_MEMORY_SIZE:
            raise ParseError(
                f"Please upload a smaller Scan report. The maximum size of a Scan report is {DATA_UPLOAD_MAX_MEMORY_SIZE / 1024 / 1024} MB"
            )

        # Load in the Excel sheet, grab the first workbook
        file_in_memory = scan_report.read()
        wb = openpyxl.load_workbook(filename=BytesIO(file_in_memory), data_only=True)

        try:
            # Store table names in the serializer
            logger.info("Collecting table names from the scan report...")
            _, self.sr_table_names = self.run_fast_consistency_checks(wb)
        except ParseError as e:
            raise e

        # If we've made it this far, the checks have passed
        return scan_report


class ScanReportCreateSerializer(DynamicFieldsMixin, serializers.ModelSerializer):
    editors = serializers.PrimaryKeyRelatedField(
        many=True, queryset=User.objects.all(), required=False
    )
    viewers = serializers.PrimaryKeyRelatedField(
        many=True, queryset=User.objects.all(), required=False
    )
    parent_dataset = serializers.PrimaryKeyRelatedField(
        queryset=Dataset.objects.order_by("name"),
        required=True,
    )
    visibility = serializers.ChoiceField(
        choices=VisibilityChoices.choices, required=True
    )

    class Meta:
        model = ScanReport
        fields = (
            "viewers",
            "editors",
            "dataset",
            "description",
            "parent_dataset",
            "visibility",
        )

    def validate(self, data):
        if request := self.context.get("request"):
            if ds := data.get("parent_dataset"):
                if not (
                    is_az_function_user(request.user)
                    or is_admin(ds, request)
                    or has_editorship(ds, request)
                ):
                    raise PermissionDenied(
                        "You must be either an admin or an editor of the parent dataset to add a new scan report to it.",
                    )
            else:
                raise NotFound("Could not find parent dataset.")
        else:
            raise NotFound("Missing request context. Unable to validate scan report.")
        return super().validate(data)


class ScanReportEditSerializer(DynamicFieldsMixin, serializers.ModelSerializer):
    mapping_status = MappingStatusSerializer()
    upload_status = serializers.SlugRelatedField(
        slug_field="value", queryset=UploadStatus.objects.all(), required=False
    )
    viewers = serializers.PrimaryKeyRelatedField(
        many=True, queryset=User.objects.all(), required=False
    )
    editors = serializers.PrimaryKeyRelatedField(
        many=True, queryset=User.objects.all(), required=False
    )

    def validate_author(self, author):
        if request := self.context.get("request"):
            if not (
                is_admin(self.instance, request) or is_az_function_user(request.user)
            ):
                raise serializers.ValidationError(
                    """You must be the author of the scan report or an admin of the parent dataset
                    to change this field."""
                )
        return author

    def validate_viewers(self, viewers):
        if request := self.context.get("request"):
            if not (
                is_admin(self.instance, request) or is_az_function_user(request.user)
            ):
                raise serializers.ValidationError(
                    """You must be the author of the scan report or an admin of the parent dataset
                    to change this field."""
                )
        return viewers

    def validate_editors(self, editors):
        if request := self.context.get("request"):
            if not (
                is_admin(self.instance, request) or is_az_function_user(request.user)
            ):
                raise serializers.ValidationError(
                    """You must be the author of the scan report or an admin of the parent dataset
                    to change this field."""
                )
        return editors

    def update(self, instance, validated_data):
        #  To update the "value" (not the id) of the Mapping status, the MappingStatusSerializer needs to be added,
        #  then to make changes there, the logic below is needed.
        if "mapping_status" in validated_data:
            new_mapping_status = MappingStatus.objects.get(
                value=validated_data.pop("mapping_status").pop("value")
            )
            instance.mapping_status = new_mapping_status

        return super().update(instance, validated_data)

    class Meta:
        model = ScanReport
        fields = "__all__"


class ScanReportFieldListSerializerV2(DynamicFieldsMixin, serializers.ModelSerializer):
    name = serializers.CharField(
        max_length=512, allow_blank=True, trim_whitespace=False
    )
    description_column = serializers.CharField(
        max_length=512, allow_blank=True, trim_whitespace=False
    )

    def validate(self, data):
        if request := self.context.get("request"):
            if srt := data.get("scan_report_table"):
                if not (
                    is_az_function_user(request.user)
                    or is_admin(srt, request)
                    or has_editorship(srt, request)
                ):
                    raise PermissionDenied(
                        "You must have editor or admin privileges on the scan report to edit its fields.",
                    )
            else:
                raise NotFound("Could not find the scan report table for this field.")
        else:
            raise serializers.ValidationError(
                "Missing request context. Unable to validate scan report field."
            )
        return super().validate(data)

    class Meta:
        model = ScanReportField
        fields = "__all__"


class DeathTableAliasMixin(serializers.Serializer):
    """
    Keeps the deprecated `death_table` flag working for API clients written
    before table roles. It reads as whether the table has the death role, and
    setting it on its own sets the role: true gives the death role, false
    turns a death table back into a standard one.
    """

    death_table = serializers.BooleanField(
        required=False, help_text="Deprecated: use table_role."
    )

    def validate(self, data):
        death_table = data.pop("death_table", None)
        if death_table is not None:
            instance = (
                self.instance if isinstance(self.instance, ScanReportTable) else None
            )
            current = instance.table_role if instance else TableRole.STANDARD
            role = data.get("table_role", current)
            if "table_role" in data and death_table != (role == TableRole.DEATH):
                raise serializers.ValidationError(
                    {"death_table": "Doesn't match table_role; send table_role only."}
                )
            if death_table:
                data["table_role"] = TableRole.DEATH
            elif role == TableRole.DEATH:
                data["table_role"] = TableRole.STANDARD
        return super().validate(data)


class ScanReportTableListSerializerV2(
    DeathTableAliasMixin, DynamicFieldsMixin, serializers.ModelSerializer
):
    date_event = ScanReportFieldListSerializerV2()
    person_id = ScanReportFieldListSerializerV2()

    class Meta:
        model = ScanReportTable
        fields = "__all__"

    def validate(self, data):
        if request := self.context.get("request"):
            if sr := data.get("scan_report"):
                if not (
                    is_az_function_user(request.user)
                    or is_admin(sr, request)
                    or has_editorship(sr, request)
                ):
                    raise PermissionDenied(
                        "You must have editor or admin privileges on the scan report to edit its tables.",
                    )
            else:
                raise NotFound("Could not find the scan report for this table.")
        else:
            raise serializers.ValidationError(
                "Missing request context. Unable to validate scan report table."
            )
        return super().validate(data)


# The domain of concepts that can fill a *_type_concept_id field
TYPE_CONCEPT_DOMAIN = "Type Concept"


class ScanReportTableEditSerializer(
    DeathTableAliasMixin, DynamicFieldsMixin, serializers.ModelSerializer
):
    class Meta:
        model = ScanReportTable
        fields = "__all__"

    def validate_type_concept(self, concept):
        if concept is not None and concept.domain_id != TYPE_CONCEPT_DOMAIN:
            raise serializers.ValidationError(
                f"{concept.concept_id} ({concept.concept_name}) is in the "
                f"{concept.domain_id} domain, not {TYPE_CONCEPT_DOMAIN}."
            )
        return concept

    @transaction.atomic
    def update(self, instance, validated_data):
        old_role = instance.table_role
        instance = super().update(instance, validated_data)
        if instance.table_role != old_role:
            # The table's rules were made for the old role (e.g. note fields filled
            # from a column's values, or a note_nlp record for every concept), so
            # they go now rather than being exported until auto-mapping, which the
            # update starts, rebuilds the ones the new role gives.
            delete_mapping_rules(instance.id)
            # Field mappings belong to the old role's OMOP table, and the NLP
            # link settings only apply to note_nlp tables
            instance.field_mappings.all().delete()
            ScanReportField.objects.filter(scan_report_table=instance).update(
                map_to_concepts=False
            )
            if instance.table_role != TableRole.NOTE_NLP:
                NlpLinkSettings.objects.filter(scan_report_table=instance).delete()
                instance.nlp_exclusions.all().delete()
        return instance


class ScanReportTableFieldMappingSerializer(serializers.Serializer):
    """
    One table-level field mapping. `omop_field` is the field's name in the OMOP
    table for the table's role (note or note_nlp); exactly one of
    `source_field` (a field of this Scan Report Table) and `constant_value` is
    given. With `map_values`, a *_concept_id field takes the concepts mapped to
    `source_field`'s values. With `vocabulary_id` (note_nlp_concept_id only),
    `source_field` holds that vocabulary's codes, looked up by Carrot Transform.
    Expects the ScanReportTable as context["table"].
    """

    omop_field = serializers.CharField()
    source_field = serializers.PrimaryKeyRelatedField(
        queryset=ScanReportField.objects.all(), required=False, allow_null=True
    )
    constant_value = serializers.CharField(
        required=False, allow_null=True, max_length=255
    )
    map_values = serializers.BooleanField(required=False, default=False)
    vocabulary_id = serializers.CharField(
        required=False, allow_null=True, max_length=20
    )

    def to_representation(self, instance: ScanReportTableFieldMapping):
        name = instance.omop_field.field
        concept_name = None
        if name.endswith("_concept_id") and (instance.constant_value or "").isdigit():
            concept = Concept.objects.filter(
                concept_id=int(instance.constant_value)
            ).first()
            concept_name = concept.concept_name if concept else None
        representation = {
            "omop_field": name,
            "source_field": instance.source_field_id,
            "source_field_name": instance.source_field.name
            if instance.source_field_id
            else None,
            "constant_value": instance.constant_value,
            "concept_name": concept_name,
            "map_values": instance.map_values,
            "vocabulary_id": instance.vocabulary_id,
        }
        if instance.map_values and instance.source_field_id:
            representation.update(value_mapping_progress(instance.source_field))
        return representation

    def validate(self, data):
        table: ScanReportTable = self.context["table"]
        fields = allowed_fields(table.table_role)
        name = data["omop_field"]
        spec = fields.get(name)
        if spec is None:
            raise serializers.ValidationError(
                {
                    "omop_field": f"'{name}' can't be mapped on a table with role "
                    f"'{table.table_role}'. Allowed: {sorted(fields) or 'none'}."
                }
            )

        source_field = data.get("source_field")
        constant = data.get("constant_value")
        vocabulary_id = data.get("vocabulary_id")
        if vocabulary_id:
            if not spec.vocabulary:
                raise serializers.ValidationError(
                    {"vocabulary_id": f"'{name}' can't take codes of a vocabulary."}
                )
            if source_field is None or constant is not None or data.get("map_values"):
                raise serializers.ValidationError(
                    f"'{name}': choose the column holding the vocabulary's codes."
                )
            if source_field.scan_report_table_id != table.id:
                raise serializers.ValidationError(
                    {
                        "source_field": f"'{name}': the source field must belong to this table."
                    }
                )
            if not Vocabulary.objects.filter(vocabulary_id=vocabulary_id).exists():
                raise serializers.ValidationError(
                    {
                        "vocabulary_id": f"'{vocabulary_id}' isn't a vocabulary loaded in Mapper."
                    }
                )
            data["omop_field"] = OmopField.objects.get(
                table__table=ROLE_OMOP_TABLE[table.table_role], field=name
            )
            return data
        data["vocabulary_id"] = None
        if data.get("map_values"):
            if not spec.values:
                raise serializers.ValidationError(
                    {
                        "map_values": f"'{name}' can't take concepts from a column's values."
                    }
                )
            if source_field is None or constant is not None:
                raise serializers.ValidationError(
                    f"'{name}': choose the column whose values are mapped to concepts."
                )
            if source_field.scan_report_table_id != table.id:
                raise serializers.ValidationError(
                    {
                        "source_field": f"'{name}': the source field must belong to this table."
                    }
                )
            # Each value fills the field with one concept, so concepts that couldn't
            # be used have to go first rather than being kept without rules
            if name != TERM_CONCEPT_FIELD:
                conflict = value_mapping_conflict(source_field, name)
                if conflict:
                    raise serializers.ValidationError(conflict)
            data["omop_field"] = OmopField.objects.get(
                table__table=ROLE_OMOP_TABLE[table.table_role], field=name
            )
            return data
        if (source_field is None) == (constant is None):
            raise serializers.ValidationError(
                f"'{name}' needs exactly one of source_field and constant_value."
            )
        if source_field is not None:
            if not spec.source:
                raise serializers.ValidationError(
                    {"source_field": f"'{name}' can't take a source field."}
                )
            if source_field.scan_report_table_id != table.id:
                raise serializers.ValidationError(
                    {
                        "source_field": f"'{name}': the source field must belong to this table."
                    }
                )
        if constant is not None:
            if not spec.constant:
                raise serializers.ValidationError(
                    {"constant_value": f"'{name}' can't take a constant value."}
                )
            if spec.date and not _is_date(constant):
                raise serializers.ValidationError(
                    {
                        "constant_value": f"'{name}': '{constant}' is not a date such as "
                        "2026-12-31."
                    }
                )
            if spec.concept and not (
                constant.isdigit()
                and Concept.objects.filter(concept_id=int(constant)).exists()
            ):
                raise serializers.ValidationError(
                    {
                        "constant_value": f"'{name}': '{constant}' is not a known concept id."
                    }
                )

        data["omop_field"] = OmopField.objects.get(
            table__table=ROLE_OMOP_TABLE[table.table_role], field=name
        )
        return data


def _is_date(value: str) -> bool:
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


class ColumnUsesSerializer(serializers.Serializer):
    """
    What one column of a note / note_nlp table is used for: the OMOP fields it
    fills, each with how (`map_values`, `vocabulary_id`, or neither if it's
    copied), and whether its values are mapped to concepts as on a standard
    table. Expects the ScanReportTable as context["table"] and the column as
    context["source_field"].
    """

    uses = serializers.ListField(child=serializers.DictField())
    map_to_concepts = serializers.BooleanField(required=False, default=False)

    def validate_uses(self, uses):
        column = self.context["source_field"]
        mappings = ScanReportTableFieldMappingSerializer(
            data=[
                {
                    "omop_field": use.get("omop_field"),
                    "map_values": use.get("map_values", False),
                    "vocabulary_id": use.get("vocabulary_id"),
                    "source_field": column.id,
                }
                for use in uses
            ],
            many=True,
            context=self.context,
        )
        mappings.is_valid(raise_exception=True)
        names = [mapping["omop_field"].field for mapping in mappings.validated_data]
        if len(names) != len(set(names)):
            raise serializers.ValidationError("Each OMOP field can only be given once.")
        return mappings.validated_data

    def validate(self, data):
        table: ScanReportTable = self.context["table"]
        column: ScanReportField = self.context["source_field"]
        concept_uses = [
            use["omop_field"].field
            for use in data["uses"]
            if use["map_values"] or use["vocabulary_id"]
        ]
        if data["map_to_concepts"]:
            if table.table_role != TableRole.NOTE:
                raise serializers.ValidationError(
                    "Only a Note table's columns can be mapped to concepts as on a "
                    "standard table. On a Note NLP table, concepts come from the term "
                    "code column."
                )
            concept_uses.append("records of their own")
        if len(concept_uses) > 1:
            raise serializers.ValidationError(
                f"The values of '{column.name}' can only be mapped to concepts for one "
                f"thing, not for {' and '.join(concept_uses)}."
            )
        if concept_uses and column.id in (table.person_id_id, table.date_event_id):
            raise serializers.ValidationError(
                f"'{column.name}' is this table's Person ID or Date Event, so its "
                "values can't be mapped to concepts."
            )
        return data


def value_mapping_progress(source_field: ScanReportField) -> dict:
    """How many of a field's values are mapped to concepts, for the UI"""
    from django.contrib.contenttypes.models import ContentType

    value_ids = ScanReportValue.objects.filter(scan_report_field=source_field).values(
        "id"
    )
    mapped = (
        ScanReportConcept.objects.filter(
            content_type=ContentType.objects.get_for_model(ScanReportValue),
            object_id__in=value_ids,
        )
        .values("object_id")
        .distinct()
        .count()
    )
    return {
        "source_field_name": source_field.name,
        "values_total": ScanReportValue.objects.filter(
            scan_report_field=source_field
        ).count(),
        "values_mapped": mapped,
    }


class ScanReportFieldEditSerializer(DynamicFieldsMixin, serializers.ModelSerializer):
    name = serializers.CharField(
        max_length=512, allow_blank=True, trim_whitespace=False
    )
    description_column = serializers.CharField(
        max_length=512, allow_blank=True, trim_whitespace=False
    )

    class Meta:
        model = ScanReportField
        fields = "__all__"
        # Set with the column's other uses: see ScanReportColumnUsesV2
        read_only_fields = ["map_to_concepts"]


class ScanReportConceptSerializerV2(DynamicFieldsMixin, serializers.ModelSerializer):
    concept = ConceptSerializerV2()

    class Meta:
        model = ScanReportConcept
        fields = ["id", "object_id", "creation_type", "content_type", "concept"]


class MappingRecommendationSerializerV3(serializers.ModelSerializer):
    concept = ConceptSerializerV2()

    class Meta:
        model = MappingRecommendation
        fields = [
            "id",
            "concept",
            "score",
            "tool_name",
            "tool_version",
            "created_at",
        ]


class ScanReportValueViewSerializerV3(serializers.ModelSerializer):
    concepts = ScanReportConceptSerializerV2(many=True, read_only=True)
    mapping_recommendations = MappingRecommendationSerializerV3(
        many=True, read_only=True
    )

    class Meta:
        model = ScanReportValue
        fields = [
            "id",
            "value",
            "frequency",
            "value_description",
            "scan_report_field",
            "concepts",
            "mapping_recommendations",
        ]


class ScanReportFieldListSerializerV3(serializers.ModelSerializer):
    concepts = ScanReportConceptSerializerV2(many=True, read_only=True)
    mapping_recommendations = MappingRecommendationSerializerV3(
        many=True, read_only=True
    )

    class Meta:
        model = ScanReportField
        fields = [
            "id",
            "name",
            "description_column",
            "type_column",
            "concepts",
            "mapping_recommendations",
        ]


class ScanReportValueViewSerializerV2(serializers.ModelSerializer):
    class Meta:
        model = ScanReportValue
        fields = ["id", "value", "frequency", "value_description", "scan_report_field"]


class ScanReportValueEditSerializer(DynamicFieldsMixin, serializers.ModelSerializer):
    value = serializers.CharField(
        max_length=2048, allow_blank=True, trim_whitespace=False
    )
    frequency = serializers.IntegerField(required=False)

    class Meta:
        model = ScanReportValue
        fields = ["id", "value", "frequency", "value_description", "scan_report_field"]


class ScanReportConceptSerializer(DynamicFieldsMixin, serializers.ModelSerializer):
    class Meta:
        model = ScanReportConcept
        fields = ["id", "object_id", "creation_type", "concept", "content_type"]


class ScanReportConceptDetailSerializerV3(
    DynamicFieldsMixin, serializers.ModelSerializer
):
    concept = ConceptSerializerV3()
    created_by = UserSerializer()

    class Meta:
        model = ScanReportConcept
        fields = [
            "id",
            "object_id",
            "creation_type",
            "created_at",
            "created_by",
            "confidence",
            "description",
            "mapping_tool",
            "mapping_tool_version",
            "concept",
            "content_type",
        ]


class GetRulesAnalysis(DynamicFieldsMixin, serializers.ModelSerializer):
    class Meta:
        model = ScanReport
        fields = "__all__"

    def to_representation(self, scan_report):
        return analyse_concepts(scan_report.id)


def concept_summary(concept_id: int | None) -> dict | None:
    """{"concept_id", "concept_name"} for a concept id, or None"""
    if concept_id is None:
        return None
    concept = Concept.objects.filter(concept_id=concept_id).first()
    return {
        "concept_id": concept_id,
        "concept_name": concept.concept_name if concept else None,
    }


class NlpDerivedRecordExclusionSerializer(serializers.Serializer):
    """
    One exclusion on a note_nlp table: rows whose `source_field` (a field of the
    table, in context["table"]) holds one of `excluded_values` give no derived
    domain records.
    """

    source_field = serializers.PrimaryKeyRelatedField(
        queryset=ScanReportField.objects.all()
    )
    excluded_values = serializers.ListField(
        child=serializers.CharField(max_length=255), allow_empty=False
    )

    def validate_source_field(self, source_field: ScanReportField):
        if source_field.scan_report_table_id != self.context["table"].id:
            raise serializers.ValidationError("The field must belong to this table.")
        return source_field

    def validate_excluded_values(self, values: list[str]):
        # Matching ignores case and surrounding spaces, so store them trimmed
        values = list(dict.fromkeys(v.strip() for v in values if v.strip()))
        if not values:
            raise serializers.ValidationError("Give at least one value to exclude.")
        return values


class NlpSettingsSerializer(serializers.Serializer):
    """
    A note_nlp table's derived-record settings: the fact_relationship link
    concepts (all three, or none), the exclusions, and whether someone has
    checked that none are needed (`all_terms_apply`). Anything left out of the
    data is left as it is.
    """

    LINK_FIELDS = [
        "source_domain_concept",
        "relationship_concept",
        "reverse_relationship_concept",
    ]

    source_domain_concept = serializers.IntegerField(required=False, allow_null=True)
    relationship_concept = serializers.IntegerField(required=False, allow_null=True)
    reverse_relationship_concept = serializers.IntegerField(
        required=False, allow_null=True
    )
    exclusions = NlpDerivedRecordExclusionSerializer(many=True, required=False)
    all_terms_apply = serializers.BooleanField(required=False)

    def validate(self, data):
        if data.get("all_terms_apply") and data.get("exclusions"):
            raise serializers.ValidationError(
                "Cannot both set exclusions and mark that no exclusions are needed."
            )
        given = [name for name in self.LINK_FIELDS if name in data]
        if given and len(given) < len(self.LINK_FIELDS):
            raise serializers.ValidationError(
                "Give all three fact_relationship concepts together."
            )
        link = [data.get(name) for name in self.LINK_FIELDS]
        if any(link) and not all(link):
            raise serializers.ValidationError(
                "Set all three fact_relationship concepts, or none of them."
            )
        for name in self.LINK_FIELDS:
            concept_id = data.get(name)
            if (
                concept_id
                and not Concept.objects.filter(concept_id=concept_id).exists()
            ):
                raise serializers.ValidationError(
                    {name: f"'{concept_id}' is not a known concept id."}
                )
        fields = [item["source_field"].id for item in data.get("exclusions", [])]
        if len(fields) != len(set(fields)):
            raise serializers.ValidationError(
                "Each field can only have one exclusion; list all its values there."
            )
        return data

    @staticmethod
    def represent(table: ScanReportTable) -> dict:
        link = NlpLinkSettings.objects.filter(scan_report_table=table).first()
        exclusions = table.nlp_exclusions.select_related("source_field").order_by(
            "source_field__name"
        )
        return {
            "source_domain_concept": concept_summary(
                link.source_domain_concept_id if link else None
            ),
            "relationship_concept": concept_summary(
                link.relationship_concept_id if link else None
            ),
            "reverse_relationship_concept": concept_summary(
                link.reverse_relationship_concept_id if link else None
            ),
            "exclusions": [
                {
                    "source_field": exclusion.source_field_id,
                    "source_field_name": exclusion.source_field.name,
                    "excluded_values": exclusion.excluded_values,
                }
                for exclusion in exclusions
            ],
            "all_terms_apply": bool(link and link.all_terms_apply),
        }

    def save_to(self, table: ScanReportTable) -> None:
        data = self.validated_data
        changes = {
            f"{name}_id": data[name] or None
            for name in self.LINK_FIELDS
            if name in data
        }
        if "all_terms_apply" in data:
            changes["all_terms_apply"] = data["all_terms_apply"]
        if data.get("exclusions"):
            changes["all_terms_apply"] = False
        NlpLinkSettings.objects.update_or_create(
            scan_report_table=table, defaults=changes
        )
        if data.get("all_terms_apply"):
            table.nlp_exclusions.all().delete()
        if "exclusions" not in data:
            return
        table.nlp_exclusions.all().delete()
        NlpDerivedRecordExclusion.objects.bulk_create(
            NlpDerivedRecordExclusion(
                scan_report_table=table,
                source_field=item["source_field"],
                excluded_values=item["excluded_values"],
            )
            for item in data.get("exclusions", [])
        )


def validation_error_detail(errors) -> str:
    """Flatten DRF validation errors into one readable message"""
    messages: list[str] = []

    def walk(value, prefix: str = ""):
        if isinstance(value, dict):
            for key, inner in value.items():
                # list items' errors are keyed by index; their messages say what
                # they're about, so only name real fields
                label = (
                    ""
                    if key == "non_field_errors" or isinstance(key, int)
                    else f"{key}: "
                )
                walk(inner, f"{prefix}{label}")
        elif isinstance(value, list):
            for item in value:
                walk(item, prefix)
        elif value:
            messages.append(f"{prefix}{value}")

    walk(errors)
    return " ".join(messages) or "Invalid data."
