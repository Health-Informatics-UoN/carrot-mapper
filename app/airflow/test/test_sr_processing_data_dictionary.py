from libs.SR_processing import core


def test_scan_report_processing_reads_persisted_dictionary_rows(mocker):
    mocker.patch(
        "libs.SR_processing.core.pull_validated_params",
        return_value={
            "scan_report_id": 42,
            "data_dictionary_blob": "legacy-dictionary.csv",
        },
    )
    mocker.patch("libs.SR_processing.core.pg_hook.run")
    mocker.patch(
        "libs.SR_processing.core.pg_hook.get_records",
        return_value=[
            ("person.csv", "sex", "M", "Male"),
            ("person.csv", "sex", "F", "Female"),
            ("person.csv", "gender", "Gender", ""),
        ],
    )
    update_dictionary = mocker.patch(
        "libs.SR_processing.core.update_temp_data_dictionary_table"
    )
    download_blob = mocker.patch(
        "libs.SR_processing.core.download_blob_to_tmp"
    )

    core.process_data_dictionary()

    update_dictionary.assert_called_once_with(
        {"person.csv": {"sex": {"M": "Male", "F": "Female"}}},
        42,
    )
    download_blob.assert_not_called()
