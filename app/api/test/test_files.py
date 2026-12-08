from unittest.mock import patch

from data.models import Concept
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from mapping.models import (
    DataPartner,
    Dataset,
    MappingRule,
    OmopField,
    OmopTable,
    Project,
    ScanReport,
    ScanReportConcept,
    ScanReportField,
    ScanReportTable,
)
from registry.models import License, MappingSet, MappingSetSeries, Origin, Status
from registry.services import scan_report_set_uri
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from test.registry_test_helper import series_id_for


class ScanReportDownloadTestCase(TestCase):
    """A scan report with a gender field, viewable by the signed-in user."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create(username="frodo", password="baggins")
        Token.objects.create(user=self.user)

        self.data_partner = DataPartner.objects.create(name="Data Partner")
        self.dataset = Dataset.objects.create(
            name="Dataset", visibility="PUBLIC", data_partner=self.data_partner
        )
        self.project = Project.objects.create(name="Project")
        self.project.members.add(self.user)
        self.project.datasets.add(self.dataset)

        self.scan_report = ScanReport.objects.create(
            author=self.user,
            name="Scan Report",
            dataset="Dataset Name",
            parent_dataset=self.dataset,
        )
        self.scan_report.viewers.add(self.user)

        self.scan_report_table = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="Table"
        )
        self.gender_field = ScanReportField.objects.create(
            scan_report_table=self.scan_report_table,
            name="gender",
            description_column="",
            type_column="VARCHAR",
        )

        self.person_table = OmopTable.objects.create(table="person")
        self.person_field = OmopField.objects.create(
            table=self.person_table, field="gender_concept_id"
        )

        self.content_type = ContentType.objects.get(
            app_label="mapping", model="scanreportfield"
        )
        self.gender_concept = Concept.objects.create(
            concept_id=910001,
            concept_name="Male",
            concept_code="Male",
            domain_id="Gender",
            vocabulary_id="Test",
            concept_class_id="Test",
            standard_concept="S",
            valid_start_date="2020-01-01",
            valid_end_date="2099-12-31",
        )

        self.client = APIClient()
        self.client.force_authenticate(self.user)


class TestFileDownloadViewPersonValidation(ScanReportDownloadTestCase):
    """
    Rule downloads must fail before any worker is triggered if the scan
    report has no mapping to the OMOP Person table, since the Person table
    is mandatory in the OMOP CDM.
    """

    def _post_download_request(self):
        return self.client.post(
            f"/api/v2/scanreports/{self.scan_report.id}/rules/downloads/",
            {"scan_report_id": self.scan_report.id, "file_type": "application/json_v1"},
        )

    @patch("files.views.worker_service.trigger_rules_export")
    def test_download_rejected_when_no_person_mapping_exists(self, mock_trigger):
        response = self._post_download_request()

        self.assertEqual(response.status_code, 400)
        mock_trigger.assert_not_called()

    @patch("files.views.worker_service.trigger_rules_export")
    def test_download_accepted_when_person_mapping_exists(self, mock_trigger):
        scan_report_concept = ScanReportConcept.objects.create(
            concept=self.gender_concept,
            content_type=self.content_type,
            object_id=self.gender_field.id,
            creation_type="M",
        )
        MappingRule.objects.create(
            scan_report=self.scan_report,
            omop_field=self.person_field,
            source_field=self.gender_field,
            concept=scan_report_concept,
        )

        response = self._post_download_request()

        self.assertEqual(response.status_code, 202)
        mock_trigger.assert_called_once()
        self.assertEqual(
            mock_trigger.call_args.args[0]["mapping_set_id"],
            scan_report_set_uri(self.scan_report),
        )


class TestSssomExportSetMetadata(ScanReportDownloadTestCase):
    """
    An SSSOM export carries the title and description of the scan report's
    latest published version in the registry, and which version that is (for
    the file's notes), never its license.
    """

    def setUp(self):
        super().setUp()
        scan_report_concept = ScanReportConcept.objects.create(
            concept=self.gender_concept,
            content_type=self.content_type,
            object_id=self.gender_field.id,
            creation_type="M",
        )
        MappingRule.objects.create(
            scan_report=self.scan_report,
            omop_field=self.person_field,
            source_field=self.gender_field,
            concept=scan_report_concept,
        )
        set_uri = scan_report_set_uri(self.scan_report)
        self.series = MappingSetSeries.objects.create(
            set_uri=set_uri, id=series_id_for(set_uri)
        )
        self.license, _ = License.objects.get_or_create(
            id="CC0-1.0",
            defaults={
                "license_iri": "https://spdx.org/licenses/CC0-1.0",
                "spdx_id": "CC0-1.0",
                "label": "Creative Commons Zero v1.0 Universal",
            },
        )

    def make_set(self, version, status, title="Demographics", **kw):
        return MappingSet.objects.create(
            series=self.series,
            set_version=version,
            title=title,
            origin_id=Origin.CARROT_DIRECT_PUBLISH,
            status_id=status,
            license=self.license,
            object_source="OMOP",
            **kw,
        )

    def export(self, file_type="text/x-sssom+tsv"):
        with patch("files.views.worker_service.trigger_rules_export") as trigger:
            response = self.client.post(
                f"/api/v2/scanreports/{self.scan_report.id}/rules/downloads/",
                {"scan_report_id": self.scan_report.id, "file_type": file_type},
            )
        self.assertEqual(response.status_code, 202)
        msg = trigger.call_args.args[0]
        return msg["set_metadata_version"], msg["set_metadata"]

    def test_unpublished_scan_report_sends_none(self):
        self.assertEqual(self.export(), (None, {}))

    def test_latest_published_version_is_sent_without_its_license(self):
        self.make_set("1.0.0", Status.PUBLISHED, title="Old title")
        self.make_set("1.10.0", Status.PUBLISHED, description="Sex and DOB")
        self.make_set("1.2.0", Status.PUBLISHED, title="Not the highest")
        self.assertEqual(
            self.export(),
            (
                "1.10.0",
                {
                    "mapping_set_title": "Demographics",
                    "mapping_set_description": "Sex and DOB",
                },
            ),
        )

    def test_withdrawn_and_draft_versions_are_ignored(self):
        self.make_set("1.0.0", Status.PUBLISHED, title="Published")
        self.make_set("2.0.0", Status.WITHDRAWN, title="Withdrawn")
        self.make_set("3.0.0", Status.DRAFT, title="Draft")
        self.assertEqual(self.export(), ("1.0.0", {"mapping_set_title": "Published"}))

    def test_date_versions_are_ordered(self):
        self.make_set("2025-12-31", Status.PUBLISHED, title="Older")
        self.make_set("2026-01-01", Status.PUBLISHED, title="Dated")
        self.assertEqual(self.export(), ("2026-01-01", {"mapping_set_title": "Dated"}))

    def test_unrecognised_versions_do_not_fail_the_export(self):
        self.make_set("v1", Status.PUBLISHED, title="Unversioned")
        self.assertEqual(self.export(), (None, {}))

    def test_other_file_types_send_none(self):
        self.make_set("1.0.0", Status.PUBLISHED)
        self.assertEqual(self.export("application/json_v1"), (None, {}))
