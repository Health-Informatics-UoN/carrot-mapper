import logging
from datetime import datetime

from libs.db import pg_hook
from libs.enums import JobStageType, StageStatusType
from libs.notifications import NotificationType, create_notification
from libs.queries import (
    CONCEPT_DETAILS,
    NO_CONCEPT_DETAILS,
    SSSOM_RULES_FILTER,
    create_file_entry_query,
    create_update_temp_rules_table_query,
)
from libs.rules_export.file_services import (
    build_rules_csv,
    build_rules_json,
    build_rules_json_v2,
    build_rules_sssom,
)
from libs.settings import (
    AIRFLOW_DEBUG_MODE,
    AIRFLOW_VAR_JSON_VERSION,
)
from libs.storage_services import upload_blob_to_storage
from libs.types import FileHandlerConfig
from libs.utils import pull_validated_params, update_job_status


def pre_process_rules(**kwargs) -> None:
    """
    Wrapper function for the rules export processing task using openpyxl

    Args:
        context: Airflow context containing task information

    Returns:
        None
    """
    # Pull validated params
    validated_params = pull_validated_params(kwargs, "validate_params_rules_export")
    scan_report_id = validated_params["scan_report_id"]
    file_type = validated_params["file_type"]

    # Map file types to temp table suffixes
    if file_type in ["application/json_v1", "application/json_v2"]:
        temp_table_suffix = "json"
    elif file_type == "csv":
        temp_table_suffix = "csv"
    else:
        temp_table_suffix = file_type

    try:
        #  Create or update the temp table with the processed rules data
        pg_hook.run(
            create_update_temp_rules_table_query
            % {
                "scan_report_id": scan_report_id,
                "file_type": temp_table_suffix,
                "concept_details": CONCEPT_DETAILS
                if temp_table_suffix == "csv"
                else NO_CONCEPT_DETAILS,
                "rules_filter": SSSOM_RULES_FILTER
                if temp_table_suffix == "sssom"
                else "",
            },
        )
    except Exception as e:
        logging.error(f"Error creating or updating the temp table: {e!s}")
        update_job_status(
            scan_report=scan_report_id,
            stage=JobStageType.DOWNLOAD_RULES,
            status=StageStatusType.FAILED,
            details=f"Error creating or updating the temp table: {e!s}",
        )
        raise e


def build_and_upload_rules_file(**kwargs) -> None:
    """
    Build and upload rules file
    """
    # Pull validated params
    validated_params = pull_validated_params(kwargs, "validate_params_rules_export")
    scan_report_id = validated_params["scan_report_id"]
    user_id = validated_params["user_id"]
    scan_report_name = validated_params["scan_report_name"]
    file_type = validated_params["file_type"]

    try:
        # Setup file config.
        file_handlers: dict[str, FileHandlerConfig] = {
            "csv": FileHandlerConfig(
                lambda: build_rules_csv(scan_report_id),
                "mapping_csv",
                "csv",
            ),
            "application/json_v1": FileHandlerConfig(
                lambda: build_rules_json(scan_report_name, scan_report_id),
                "mapping_json",
                "json",
            ),
            "application/json_v2": FileHandlerConfig(
                lambda: build_rules_json_v2(scan_report_name, scan_report_id),
                "mapping_json_v2",
                "json",
            ),
            "sssom": FileHandlerConfig(
                lambda: build_rules_sssom(
                    scan_report_id,
                    user_id,
                    # optional: sent by the API, not required by param validation
                    kwargs["dag_run"].conf.get("mapper_version"),
                    kwargs["dag_run"].conf.get("mapping_set_id"),
                    kwargs["dag_run"].conf.get("set_metadata"),
                    kwargs["dag_run"].conf.get("set_metadata_version"),
                ),
                "mapping_sssom",
                "sssom.tsv",
            ),
            "json": FileHandlerConfig(
                lambda: (
                    build_rules_json_v2(scan_report_name, scan_report_id)
                    if AIRFLOW_VAR_JSON_VERSION == "v2"
                    else build_rules_json(scan_report_name, scan_report_id)
                ),
                (
                    "mapping_json_v2"
                    if AIRFLOW_VAR_JSON_VERSION == "v2"
                    else "mapping_json"
                ),
                "json",
            ),
        }
        config = file_handlers[file_type]

        # Generate it
        file = config.handler()
        file_type_value = config.file_type_value
        file_extension = config.file_extension

        # build file name
        if file_type in ["application/json_v1", "application/json_v2"]:
            version = "V1" if file_type == "application/json_v1" else "V2"
            filename = f"Rules - {scan_report_name} - {scan_report_id} - {version} - {datetime.now()}.{file_extension}"
        else:
            filename = f"Rules - {scan_report_name} - {scan_report_id} - {datetime.now()}.{file_extension}"

        # Upload to blob storage
        upload_blob_to_storage(
            container_name="rules-exports",
            blob_name=filename,
            data=file,
            content_type=(
                "text/tab-separated-values" if file_type == "sssom" else file_type
            ),
        )

        # Get file_type_id from files_filetype table
        file_type_id_query = """
            SELECT id FROM files_filetype WHERE value = %(file_type_value)s
        """
        file_type_id_result = pg_hook.get_first(
            file_type_id_query, parameters={"file_type_value": file_type_value}
        )
        if not file_type_id_result:
            raise ValueError(f"No file type found for value: {file_type_value}")
        file_type_id = file_type_id_result[0]

        try:
            # Create file entry in the database
            pg_hook.run(
                create_file_entry_query,
                parameters={
                    "name": filename,
                    "file_url": filename,
                    "user_id": user_id,
                    "file_type_id": file_type_id,
                    "scan_report_id": scan_report_id,
                    "created_at": datetime.now(),
                    "updated_at": datetime.now(),
                },
            )
            update_job_status(
                scan_report=scan_report_id,
                stage=JobStageType.DOWNLOAD_RULES,
                status=StageStatusType.COMPLETE,
                details="Rules file successfully created and uploaded to blob storage",
            )
            create_notification(
                scan_report_id=scan_report_id,
                notif_type=NotificationType.RULES_EXPORT_COMPLETE,
                text=f"Your rules export for '{scan_report_name}' is ready to download",
                url=f"/scanreports/{scan_report_id}/downloads",
            )

            if AIRFLOW_DEBUG_MODE == "true":
                return
            # Clean up
            pg_hook.run(
                "DROP TABLE IF EXISTS temp_rules_export_%(scan_report_id)s_%(file_type)s"
                % {
                    "scan_report_id": scan_report_id,
                    "file_type": (
                        "json"
                        if file_type in ["application/json_v1", "application/json_v2"]
                        else file_type
                    ),
                }
            )
        except Exception as e:
            logging.error(f"Error creating file entry: {e!s}")
            update_job_status(
                scan_report=scan_report_id,
                stage=JobStageType.DOWNLOAD_RULES,
                status=StageStatusType.FAILED,
                details=f"Export rules file failed: {e!s}",
            )
            raise e
    except Exception as e:
        logging.error(f"Error building and uploading rules file: {e!s}")
        update_job_status(
            scan_report=scan_report_id,
            stage=JobStageType.DOWNLOAD_RULES,
            status=StageStatusType.FAILED,
            details=f"Export rules file failed: {e!s}",
        )
        raise e
