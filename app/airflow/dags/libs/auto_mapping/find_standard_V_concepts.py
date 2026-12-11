import logging

from airflow.exceptions import AirflowException
from libs.db import pg_hook
from libs.queries import (
    drop_value_mapped_conflicts_query,
    locked_columns_query,
)
from libs.utils import (
    JobStageType,
    StageStatusType,
    pull_validated_params,
    update_job_status,
)


def find_standard_concepts(**kwargs) -> None:
    """
    Maps source field values to standard OMOP concepts based on field-vocabulary pairs.

    Creates a temporary table to store mapping information between source values and
    standard concepts. For each field-vocabulary pair provided, finds corresponding
    standard concepts in the OMOP vocabulary and inserts them into the temporary table.
    Validated params needed are:
    - scan_report_id (int): The ID of the scan report to process
    - table_id (int): The ID of the scan report table to process
    - field_vocab_pairs (list): List of dictionaries containing field-vocab pairs
        For example:
        "field_vocab_pairs": [
            {
                "sr_field_id": "437",
                "field_data_type": "VARCHAR",
                "vocabulary_id": "ICD10"
            }
        ]
    """
    # TODO: add allowed domains to the docs and UI
    allowed_domains = [
        "Condition",
        "Drug",
        "Procedure",
        "Specimen",
        "Device",
        "Measurement",
        "Observation",
        "Gender",
        "Race",
        "Ethnicity",
        "Spec Anatomic Site",
    ]
    # Flag to skip this check when necessary
    skip_domains_check = False

    # Get validated parameters from XCom
    validated_params = pull_validated_params(kwargs, "validate_params_auto_mapping")

    field_vocab_pairs = validated_params["field_vocab_pairs"]
    if not field_vocab_pairs:
        logging.info("Skipped, no field-vocab pairs provided")
        update_job_status(
            scan_report=validated_params["scan_report_id"],
            scan_report_table=validated_params["table_id"],
            stage=JobStageType.BUILD_CONCEPTS_FROM_DICT,
            status=StageStatusType.COMPLETE,
            details="Skipped, no field-vocab pairs provided",
        )
    else:
        scan_report_id = validated_params["scan_report_id"]
        table_id = validated_params["table_id"]
        # Create the temporary table once, outside the loop, with all the columns needed
        create_table_query = """
        -- Prevent duplicate creation of the temp standard concepts table, in case of re-running the DAG after a bug fix
        DROP TABLE IF EXISTS temp_standard_concepts_%(table_id)s;
        CREATE TABLE temp_standard_concepts_%(table_id)s (
            sr_value_id INTEGER,
            source_concept_id INTEGER,
            standard_concept_id INTEGER
        );
        """
        try:
            pg_hook.run(create_table_query, parameters={"table_id": table_id})
            logging.info(
                f"Successfully created temp_standard_concepts_{table_id} table"
            )
        except Exception as e:
            logging.error(
                f"Failed to create temp_standard_concepts_{table_id} table: {str(e)}"
            )
            update_job_status(
                scan_report=scan_report_id,
                scan_report_table=table_id,
                stage=JobStageType.BUILD_CONCEPTS_FROM_DICT,
                status=StageStatusType.FAILED,
                details=f"Error in creating temp_standard_concepts_{table_id} table: {str(e)}",
            )
            raise

        # Process each field-vocabulary pair
        for pair in field_vocab_pairs:
            sr_field_id = pair["sr_field_id"]
            vocabulary_id = pair["vocabulary_id"].upper()

            if not sr_field_id or not vocabulary_id:
                raise AirflowException(
                    "Invalid field_vocab_pair: requires sr_field_id and vocabulary_id"
                )

            update_job_status(
                scan_report=scan_report_id,
                scan_report_table=table_id,
                stage=JobStageType.BUILD_CONCEPTS_FROM_DICT,
                status=StageStatusType.IN_PROGRESS,
                details=f"Finding standard concepts for field ID {sr_field_id} with vocabulary ID {vocabulary_id}",
            )
            # Insert data for each field-vocabulary pair
            # MATERIALIZED makes the planner start from the field's few values. Without it,
            # stale OMOP stats can make it scan every 'Maps to' relationship first (minutes vs ms).
            find_standard_concepts_query = f"""
            INSERT INTO temp_standard_concepts_%(table_id)s (sr_value_id, source_concept_id, standard_concept_id)
            WITH sr_value AS MATERIALIZED (
                SELECT id, value
                FROM mapping_scanreportvalue
                WHERE scan_report_field_id = %(sr_field_id)s
                AND scan_report_field_id NOT IN ({locked_columns_query})
            )
            SELECT
                sr_value.id AS sr_value_id,
                src_concept.concept_id AS source_concept_id,
                std_concept.concept_id AS standard_concept_id
            FROM sr_value
            JOIN omop.concept AS src_concept ON
                src_concept.concept_code = sr_value.value AND
                UPPER(src_concept.vocabulary_id) = %(vocabulary_id)s
            JOIN omop.concept_relationship AS concept_relationship ON
                concept_relationship.concept_id_1 = src_concept.concept_id AND
                concept_relationship.relationship_id = 'Maps to' AND
                -- deprecated mappings stay in the table with invalid_reason 'D' or 'U'
                concept_relationship.invalid_reason IS NULL
            JOIN omop.concept AS std_concept ON
                std_concept.concept_id = concept_relationship.concept_id_2
                AND std_concept.standard_concept = 'S'
                AND (
                    %(skip_domains_check)s = true
                    OR std_concept.domain_id = ANY(%(allowed_domains)s)
                    -- Values of a column filling one note / note_nlp field (e.g.
                    -- note_class_concept_id) can map to concepts of any domain
                    OR EXISTS (
                        SELECT 1 FROM mapping_scanreporttablefieldmapping AS field_mapping
                        WHERE field_mapping.source_field_id = %(sr_field_id)s
                        AND field_mapping.map_values
                    )
                );
            """
            try:
                pg_hook.run(
                    find_standard_concepts_query,
                    parameters={
                        "table_id": table_id,
                        "sr_field_id": sr_field_id,
                        "vocabulary_id": vocabulary_id,
                        "skip_domains_check": skip_domains_check,
                        "allowed_domains": allowed_domains,
                    },
                )
                logging.info(
                    f"Successfully inserted standard concepts for field ID {sr_field_id}"
                )
            except Exception as e:
                logging.error(
                    f"Failed to insert standard concepts for field ID {sr_field_id}: {str(e)}"
                )
                update_job_status(
                    scan_report=scan_report_id,
                    scan_report_table=table_id,
                    stage=JobStageType.BUILD_CONCEPTS_FROM_DICT,
                    status=StageStatusType.FAILED,
                    details=f"Error in finding standard concepts for field ID {sr_field_id}: {str(e)}",
                )
                raise


def create_standard_concepts(**kwargs) -> None:
    """
    Create standard concepts for field values in the mapping_scanreportconcept table.
    Only inserts concepts that don't already exist.
    Validated params needed are:
    - scan_report_id (int): The ID of the scan report to process
    - table_id (int): The ID of the scan report table to process
    """
    # Get validated parameters from XCom
    validated_params = pull_validated_params(kwargs, "validate_params_auto_mapping")
    field_vocab_pairs = validated_params["field_vocab_pairs"]
    if not field_vocab_pairs:
        logging.info("Skipped, no field-vocab pairs provided")
    else:
        scan_report_id = validated_params["scan_report_id"]
        table_id = validated_params["table_id"]

        # source_concept_id keeps the concept the value's code was looked up as in the
        # source vocabulary, so <domain>_source_concept_id rules can use it (#1006)
        # A value of a column filling one concept field (e.g. note_class_concept_id)
        # only takes a concept if it has none and the choice is clear
        create_concept_query = (
            drop_value_mapped_conflicts_query(
                "temp_standard_concepts_%(table_id)s",
                "sr_value_id",
                "standard_concept_id",
            )
            + """
            -- Insert standard concepts for field values (only if they don't already exist)
            INSERT INTO mapping_scanreportconcept (
                created_at,
                updated_at,
                object_id,
                creation_type,
                source_concept_id,
                concept_id,
                content_type_id
            )
            SELECT
                NOW(),
                NOW(),
                temp_std_concepts.sr_value_id,
                'V',           -- Creation type: Built from Vocab dict
                temp_std_concepts.source_concept_id,
                temp_std_concepts.standard_concept_id,
                (SELECT id FROM django_content_type WHERE app_label = 'mapping' AND model = 'scanreportvalue')
            FROM temp_standard_concepts_%(table_id)s AS temp_std_concepts
            WHERE NOT EXISTS (
                -- Check if the concept already exists
                SELECT 1 FROM mapping_scanreportconcept
                WHERE object_id = temp_std_concepts.sr_value_id
                AND concept_id = temp_std_concepts.standard_concept_id
                AND content_type_id = (
                    SELECT id FROM django_content_type
                    WHERE app_label = 'mapping' AND model = 'scanreportvalue'
                )
            );

            -- Backfill the source concept on Vocab concepts created before it was recorded
            UPDATE mapping_scanreportconcept AS sr_concept
            SET source_concept_id = temp_std_concepts.source_concept_id
            FROM temp_standard_concepts_%(table_id)s AS temp_std_concepts
            WHERE sr_concept.object_id = temp_std_concepts.sr_value_id
            AND sr_concept.concept_id = temp_std_concepts.standard_concept_id
            AND sr_concept.creation_type = 'V'
            AND sr_concept.source_concept_id IS NULL
            AND sr_concept.content_type_id = (
                SELECT id FROM django_content_type
                WHERE app_label = 'mapping' AND model = 'scanreportvalue'
            );
            """
        )
        try:
            pg_hook.run(create_concept_query, parameters={"table_id": table_id})
            logging.info("Successfully created standard concepts")
            update_job_status(
                scan_report=scan_report_id,
                scan_report_table=table_id,
                stage=JobStageType.BUILD_CONCEPTS_FROM_DICT,
                status=StageStatusType.COMPLETE,
                details="Standard concepts successfully created from data dictionary",
            )
        except Exception as e:
            logging.error(f"Database error in create_standard_concepts: {str(e)}")
            update_job_status(
                scan_report=scan_report_id,
                scan_report_table=table_id,
                stage=JobStageType.BUILD_CONCEPTS_FROM_DICT,
                status=StageStatusType.FAILED,
                details=f"Error when creating standard concepts: {str(e)}",
            )
