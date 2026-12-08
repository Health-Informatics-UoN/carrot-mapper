import importlib
from unittest.mock import patch

from activity_log.models import ActivityLog, Verb
from data.models import Concept
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from django.utils import timezone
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
from registry.models import (
    CARROT_MAPPING_SET_NAMESPACE,
    REGISTRY_TERMS_VERSION,
    ImportJob,
    ImportJobStatus,
    License,
    MappingSet,
    MappingSetSeries,
    Origin,
    Status,
)
from registry.services import scan_report_set_uri
from rest_framework.test import APIClient

from test.registry_test_helper import series_id_for

TRIGGER = "registry.services.worker_service.trigger_registry_import"


OPEN_LICENSE_IDS = {
    "CC0-1.0",
    "PDDL-1.0",
}

seed_migration = importlib.import_module(
    "registry.migrations.0010_open_licenses_and_terms_acceptance"
)


def reseed():
    seed_migration.seed_open_licenses(django_apps, None)


class TestRegistryLicenses(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = "/api/v2/registry/licenses/"

    def test_lists_seeded_allowlist(self):
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual({lic["id"] for lic in response.data}, OPEN_LICENSE_IDS)
        self.assertIn(
            {
                "id": "CC0-1.0",
                "license_iri": "https://spdx.org/licenses/CC0-1.0",
                "label": "Creative Commons Zero v1.0 Universal",
                "is_open": True,
                "is_deprecated": False,
            },
            response.data,
        )

    def test_hides_deprecated_licenses(self):
        License.objects.create(
            id="deprecated-license",
            license_iri="https://example.com/licenses/deprecated",
            label="Deprecated license",
            is_deprecated=True,
        )

        response = self.client.get(self.url)

        self.assertEqual({lic["id"] for lic in response.data}, OPEN_LICENSE_IDS)

    def test_public_and_read_only(self):
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.client.force_authenticate(
            get_user_model().objects.create(username="license_user")
        )
        self.assertEqual(self.client.post(self.url, {}, format="json").status_code, 405)


class TestSeedOpenLicensesMigration(TestCase):
    def test_seeds_exactly_the_allowlist(self):
        self.assertEqual(
            set(License.objects.values_list("id", flat=True)), OPEN_LICENSE_IDS
        )
        for lic in License.objects.all():
            self.assertTrue(lic.is_open)
            self.assertFalse(lic.is_deprecated)
            self.assertEqual(lic.spdx_id, lic.id)
            self.assertEqual(lic.license_iri, f"https://spdx.org/licenses/{lic.id}")
            self.assertTrue(lic.see_also)

    def test_is_idempotent(self):
        before = list(License.objects.order_by("id").values())
        reseed()
        self.assertEqual(list(License.objects.order_by("id").values()), before)

    def test_restores_edited_allowlisted_rows(self):
        License.objects.filter(id="CC0-1.0").update(
            license_iri="https://creativecommons.org/publicdomain/zero/1.0/",
            is_deprecated=True,
            see_also=[],
        )
        reseed()
        lic = License.objects.get(id="CC0-1.0")
        self.assertEqual(lic.license_iri, "https://spdx.org/licenses/CC0-1.0")
        self.assertFalse(lic.is_deprecated)
        self.assertIn(
            "https://creativecommons.org/publicdomain/zero/1.0/", lic.see_also
        )

    def test_deletes_unused_and_deprecates_referenced_other_licenses(self):
        License.objects.create(
            id="MIT", license_iri="https://spdx.org/licenses/MIT", label="MIT"
        )
        apache = License.objects.create(
            id="Apache-2.0",
            license_iri="https://spdx.org/licenses/Apache-2.0",
            label="Apache License 2.0",
        )
        set_uri = "https://x/apache"
        series = MappingSetSeries.objects.create(
            id=series_id_for(set_uri), set_uri=set_uri
        )
        MappingSet.objects.create(
            series=series,
            set_version="1.0.0",
            title="Apache set",
            origin_id=Origin.SSSOM_UPLOAD,
            status_id=Status.PUBLISHED,
            license=apache,
            object_source="OMOP",
        )
        # a set without a licence must not stop unused licences being deleted
        MappingSet.objects.create(
            series=series,
            set_version="0.1.0",
            title="Unlicensed set",
            origin_id=Origin.SSSOM_UPLOAD,
            status_id=Status.DRAFT,
            object_source="OMOP",
        )

        reseed()

        self.assertFalse(License.objects.filter(id="MIT").exists())
        self.assertTrue(License.objects.get(id="Apache-2.0").is_deprecated)
        self.assertEqual(
            set(
                License.objects.filter(is_deprecated=False).values_list("id", flat=True)
            ),
            OPEN_LICENSE_IDS,
        )


class TestScanReportRegistryPublish(TestCase):
    def setUp(self):
        User = get_user_model()
        self.author = User.objects.create(username="frodo_baggins")
        self.viewer = User.objects.create(username="sam_gamgee")

        dataset = Dataset.objects.create(
            name="Dataset",
            visibility="PUBLIC",
            data_partner=DataPartner.objects.create(name="Data Partner"),
        )
        project = Project.objects.create(name="Project")
        project.members.add(self.author, self.viewer)
        project.datasets.add(dataset)

        self.scan_report = ScanReport.objects.create(
            author=self.author,
            name="Scan Report",
            dataset="Dataset Name",
            parent_dataset=dataset,
            visibility="PUBLIC",
        )
        self.table = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="Table"
        )
        self.field = ScanReportField.objects.create(
            scan_report_table=self.table,
            name="gender",
            description_column="",
            type_column="VARCHAR",
        )
        self.person = OmopTable.objects.create(table="person")
        self.concept = Concept.objects.create(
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
        self.sr_concept = ScanReportConcept.objects.create(
            concept=self.concept,
            content_type=ContentType.objects.get(
                app_label="mapping", model="scanreportfield"
            ),
            object_id=self.field.id,
            creation_type="M",
        )

        self.client = APIClient()
        self.client.force_authenticate(self.author)
        self.url = (
            f"/api/v2/registry/scanreports/{self.scan_report.id}/registry-publish/"
        )
        self.body = {
            "title": "Gender mappings",
            "include_author_orcid_ids": True,
            "release_type": "minor",
            "license": "CC0-1.0",
            "description": "Mappings from the test scan report.",
            "accept_terms": True,
            "terms_version": REGISTRY_TERMS_VERSION,
        }

    def _add_rule(self, omop_field_name="gender_concept_id"):
        MappingRule.objects.create(
            scan_report=self.scan_report,
            omop_field=OmopField.objects.create(
                table=self.person, field=omop_field_name
            ),
            source_field=self.field,
            concept=self.sr_concept,
        )

    @patch(TRIGGER, return_value="manual__run-1")
    def test_publish_creates_job_and_triggers_dag(self, mock_trigger):
        self._add_rule()

        response = self.client.post(self.url, self.body, format="json")

        self.assertEqual(response.status_code, 202)
        job = ImportJob.objects.get(pk=response.data["import_job_id"])
        self.assertEqual(response.data["status"], ImportJobStatus.PENDING)
        self.assertEqual(response.data["set_version"], "1.0.0")
        self.assertEqual(job.origin_id, Origin.CARROT_DIRECT_PUBLISH)
        self.assertEqual(job.submitted_by, self.author)
        self.assertEqual(job.dag_run_id, "manual__run-1")
        self.assertEqual(job.terms_version, REGISTRY_TERMS_VERSION)
        self.assertIsNotNone(job.terms_accepted_at)

        conf = mock_trigger.call_args.args[0]
        self.assertEqual(conf["import_job_id"], str(job.id))
        self.assertEqual(conf["origin"], Origin.CARROT_DIRECT_PUBLISH)
        self.assertEqual(conf["scan_report_id"], self.scan_report.id)
        self.assertEqual(conf["user_id"], self.author.id)
        self.assertEqual(
            conf["overrides"],
            {
                "set_uri": scan_report_set_uri(self.scan_report),
                "set_version": "1.0.0",
                "title": "Gender mappings",
                "include_author_orcid_ids": True,
                "description": "Mappings from the test scan report.",
                "license": "CC0-1.0",
                "status": Status.PUBLISHED,
            },
        )
        self.assertTrue(
            ActivityLog.objects.filter(
                scope_id=self.scan_report.id, verb=Verb.REGISTRY_PUBLISH_REQUESTED
            ).exists()
        )

    @patch(TRIGGER, return_value="manual__run-orcid")
    def test_publish_passes_author_orcid_flag(self, mock_trigger):
        self._add_rule()

        for enabled in (True, False):
            with self.subTest(enabled=enabled):
                response = self.client.post(
                    self.url,
                    {**self.body, "include_author_orcid_ids": enabled},
                    format="json",
                )
                self.assertEqual(response.status_code, 202)
                self.assertEqual(
                    mock_trigger.call_args.args[0]["overrides"][
                        "include_author_orcid_ids"
                    ],
                    enabled,
                )
                ImportJob.objects.update(status=ImportJobStatus.FAILED)

    @patch(TRIGGER)
    def test_viewer_cannot_publish(self, mock_trigger):
        self._add_rule()
        self.client.force_authenticate(self.viewer)

        response = self.client.post(self.url, self.body, format="json")

        self.assertEqual(response.status_code, 403)
        mock_trigger.assert_not_called()

    @patch(TRIGGER)
    def test_rejected_without_concept_mappings(self, mock_trigger):
        # Rules to non-concept fields produce no SSSOM rows.
        self._add_rule(omop_field_name="person_id")

        response = self.client.post(self.url, self.body, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertFalse(ImportJob.objects.exists())
        mock_trigger.assert_not_called()

    @patch(TRIGGER)
    def test_rejected_without_accepting_terms(self, mock_trigger):
        self._add_rule()
        without_terms = {k: v for k, v in self.body.items() if k != "accept_terms"}

        for body in (without_terms, {**self.body, "accept_terms": False}):
            with self.subTest(accept_terms=body.get("accept_terms")):
                response = self.client.post(self.url, body, format="json")

                self.assertEqual(response.status_code, 400)
                self.assertIn("accept_terms", response.data)

        self.assertIn("/registry/terms", str(response.data["accept_terms"]))
        self.assertFalse(ImportJob.objects.exists())
        mock_trigger.assert_not_called()

    @patch(TRIGGER)
    def test_rejected_with_missing_or_stale_terms_version(self, mock_trigger):
        self._add_rule()
        without_version = {k: v for k, v in self.body.items() if k != "terms_version"}

        for body in (without_version, {**self.body, "terms_version": "2000-01-old"}):
            with self.subTest(terms_version=body.get("terms_version")):
                response = self.client.post(self.url, body, format="json")

                self.assertEqual(response.status_code, 400)
                self.assertIn("terms_version", response.data)

        self.assertFalse(ImportJob.objects.exists())
        mock_trigger.assert_not_called()

    @patch(TRIGGER, return_value="manual__run-1")
    def test_terms_acceptance_is_not_sent_to_the_dag(self, mock_trigger):
        self._add_rule()

        self.client.post(self.url, self.body, format="json")

        conf = mock_trigger.call_args.args[0]
        for key in ("accept_terms", "terms_version"):
            self.assertNotIn(key, conf)
            self.assertNotIn(key, conf["overrides"])

    @patch(TRIGGER)
    def test_rejected_with_unknown_license(self, mock_trigger):
        self._add_rule()

        # CC-BY-4.0 is open, but not on the first launch's allowlist
        for license_id in ("NOT-A-LICENSE", "CC-BY-4.0"):
            with self.subTest(license=license_id):
                response = self.client.post(
                    self.url, {**self.body, "license": license_id}, format="json"
                )

                self.assertEqual(response.status_code, 400)
                self.assertIn("license", response.data)
        mock_trigger.assert_not_called()

    @patch(TRIGGER)
    def test_rejected_with_deprecated_license(self, mock_trigger):
        self._add_rule()
        License.objects.create(
            id="MIT",
            license_iri="https://spdx.org/licenses/MIT",
            label="MIT License",
            is_deprecated=True,
        )

        response = self.client.post(
            self.url, {**self.body, "license": "MIT"}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("license", response.data)
        mock_trigger.assert_not_called()

    def _series(self, **owner):
        """This scan report's series, created with ``owner`` if it's new."""
        set_uri = scan_report_set_uri(self.scan_report)
        series, _ = MappingSetSeries.objects.get_or_create(
            set_uri=set_uri, defaults={"id": series_id_for(set_uri), **owner}
        )
        return series

    def _add_version(
        self, version, status=Status.PUBLISHED, title="Existing", description=""
    ):
        MappingSet.objects.create(
            series=self._series(source_scan_report=self.scan_report),
            set_version=version,
            title=title,
            description=description,
            origin_id=Origin.CARROT_DIRECT_PUBLISH,
            source_scan_report=self.scan_report,
            status_id=status,
        )

    @patch(TRIGGER, return_value="run")
    def test_version_is_bumped_from_the_highest_existing_one(self, mock_trigger):
        self._add_rule()
        # Withdrawn and draft versions still hold their numbers, and versions
        # compare numerically (1.10.0 > 1.9.0), not by creation order.
        self._add_version("1.10.0", Status.WITHDRAWN)
        self._add_version("1.9.0")
        self._add_version("1.2.3", Status.DRAFT)

        for release_type, expected in (
            ("major", "2.0.0"),
            ("minor", "1.11.0"),
            ("patch", "1.10.1"),
        ):
            with self.subTest(release_type=release_type):
                response = self.client.post(
                    self.url, {**self.body, "release_type": release_type}, format="json"
                )
                self.assertEqual(response.status_code, 202)
                self.assertEqual(response.data["set_version"], expected)
                self.assertEqual(
                    mock_trigger.call_args.args[0]["overrides"]["set_version"],
                    expected,
                )
                ImportJob.objects.update(status=ImportJobStatus.FAILED)

    @patch(TRIGGER)
    def test_rejected_with_unknown_release_type(self, mock_trigger):
        self._add_rule()

        response = self.client.post(
            self.url, {**self.body, "release_type": "1.0.0"}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("release_type", response.data)
        mock_trigger.assert_not_called()

    @patch(TRIGGER)
    def test_conflict_when_an_existing_version_is_not_semver(self, mock_trigger):
        self._add_rule()
        self._add_version("2026-11-04")

        response = self.client.post(self.url, self.body, format="json")

        self.assertEqual(response.status_code, 409)
        self.assertIn("non-SemVer", str(response.data["detail"]))
        mock_trigger.assert_not_called()

    def test_set_uri_is_the_scan_reports_uuid(self):
        other = ScanReport.objects.create(
            author=self.author, name="Other", dataset="Other"
        )

        self.assertEqual(
            scan_report_set_uri(self.scan_report),
            f"{CARROT_MAPPING_SET_NAMESPACE}{self.scan_report.uuid}",
        )
        self.assertNotEqual(
            scan_report_set_uri(self.scan_report), scan_report_set_uri(other)
        )

    def test_get_returns_latest_and_next_versions(self):
        self.client.force_authenticate(self.viewer)

        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {
                "series_id": None,
                "latest_version": None,
                "next_versions": {"major": "1.0.0", "minor": "1.0.0", "patch": "1.0.0"},
                "latest_job": None,
            },
        )

        self._add_version("0.9.0")
        self._add_version("1.4.2", Status.WITHDRAWN)
        response = self.client.get(self.url)
        self.assertEqual(
            response.data,
            {
                "series_id": str(series_id_for(scan_report_set_uri(self.scan_report))),
                "latest_version": "1.4.2",
                "next_versions": {"major": "2.0.0", "minor": "1.5.0", "patch": "1.4.3"},
                "latest_job": None,
            },
        )

    @patch(TRIGGER, return_value="run")
    def test_get_returns_latest_publish_job(self, mock_trigger):
        self._add_rule()
        job_id = self.client.post(self.url, self.body, format="json").data[
            "import_job_id"
        ]
        self.client.force_authenticate(self.viewer)

        self.assertEqual(
            self.client.get(self.url).data["latest_job"],
            {
                "import_job_id": str(job_id),
                "status": ImportJobStatus.PENDING,
                "set_version": "1.0.0",
                "series": None,
                "mapping_set": None,
            },
        )

        ImportJob.objects.filter(pk=job_id).update(
            status=ImportJobStatus.FAILED,
            error_message="boom",
            finished_at=timezone.now(),
        )
        latest_job = self.client.get(self.url).data["latest_job"]
        self.assertEqual(latest_job["status"], ImportJobStatus.FAILED)
        self.assertNotIn("error_message", latest_job)

        # Another scan report's publish isn't this one's.
        ImportJob.objects.filter(pk=job_id).update(
            params={"scan_report_id": self.scan_report.pk + 1}
        )
        self.assertIsNone(self.client.get(self.url).data["latest_job"])

    @patch(TRIGGER, return_value="run")
    def test_latest_job_identifies_the_version_it_loaded(self, mock_trigger):
        self._add_rule()
        job_id = self.client.post(self.url, self.body, format="json").data[
            "import_job_id"
        ]
        # What the registry_import DAG does once the file is loaded.
        series = MappingSetSeries.objects.create(
            id=self.scan_report.uuid,
            set_uri=scan_report_set_uri(self.scan_report),
            publisher=self.author,
            source_scan_report=self.scan_report,
        )
        mapping_set = MappingSet.objects.create(
            series=series,
            set_version="1.0.0",
            title="Gender mappings",
            origin_id=Origin.CARROT_DIRECT_PUBLISH,
            status_id=Status.PUBLISHED,
            import_job_id=job_id,
            publisher=self.author,
        )
        ImportJob.objects.filter(pk=job_id).update(
            status=ImportJobStatus.SUCCEEDED, finished_at=timezone.now()
        )

        latest_job = self.client.get(self.url).data["latest_job"]
        self.assertEqual(latest_job["series"], str(series.id))
        self.assertEqual(latest_job["mapping_set"], str(mapping_set.id))

    @patch(TRIGGER, return_value="run")
    def test_new_version_of_own_set_is_accepted(self, mock_trigger):
        self._add_rule()
        MappingSet.objects.create(
            series=self._series(source_scan_report=self.scan_report),
            set_version="1.0.0",
            title="Existing",
            origin_id=Origin.CARROT_DIRECT_PUBLISH,
            source_scan_report=self.scan_report,
        )

        response = self.client.post(self.url, self.body, format="json")

        self.assertEqual(response.status_code, 202)

    @patch(TRIGGER, return_value="run")
    def test_blank_metadata_reuses_the_first_versions(self, mock_trigger):
        self._add_rule()
        self._add_version("1.0.0", title="First title", description="First one")
        self._add_version("1.1.0", title="Renamed", description="Second one")

        response = self.client.post(
            self.url, {**self.body, "title": "", "description": ""}, format="json"
        )

        self.assertEqual(response.status_code, 202)
        overrides = mock_trigger.call_args.args[0]["overrides"]
        self.assertEqual(overrides["title"], "First title")
        self.assertEqual(overrides["description"], "First one")

    @patch(TRIGGER)
    def test_title_is_required_for_the_first_publish(self, mock_trigger):
        self._add_rule()
        body = {key: value for key, value in self.body.items() if key != "title"}

        for request_body in (body, {**body, "title": "  "}):
            with self.subTest(title=request_body.get("title")):
                response = self.client.post(self.url, request_body, format="json")

                self.assertEqual(response.status_code, 400)
                self.assertIn("title", response.data)
        mock_trigger.assert_not_called()

    @patch(TRIGGER, return_value="run")
    def test_new_versions_ignore_a_given_title(self, mock_trigger):
        self._add_rule()
        self._add_version("1.0.0", title="First title", description="First one")

        response = self.client.post(
            self.url,
            {**self.body, "title": "New title", "description": "New one"},
            format="json",
        )

        self.assertEqual(response.status_code, 202)
        overrides = mock_trigger.call_args.args[0]["overrides"]
        self.assertEqual(overrides["title"], "First title")
        self.assertEqual(overrides["description"], "First one")

    @patch(TRIGGER)
    def test_conflict_when_set_uri_belongs_to_another_publisher(self, mock_trigger):
        self._add_rule()
        # e.g. an SSSOM upload that claimed this scan report's set_uri first
        MappingSet.objects.create(
            series=self._series(publisher=self.viewer),
            set_version="0.1",
            title="Someone else's",
            origin_id=Origin.SSSOM_UPLOAD,
            publisher=self.viewer,
        )

        response = self.client.post(self.url, self.body, format="json")

        self.assertEqual(response.status_code, 409)
        self.assertIn(
            "not published from this scan report", str(response.data["detail"])
        )
        mock_trigger.assert_not_called()

    @patch(TRIGGER, return_value="run")
    def test_identical_in_flight_publish_returns_existing_job(self, mock_trigger):
        self._add_rule()

        first = self.client.post(self.url, self.body, format="json")
        second = self.client.post(self.url, self.body, format="json")

        self.assertEqual(second.status_code, 202)
        self.assertEqual(second.data["import_job_id"], first.data["import_job_id"])
        self.assertEqual(ImportJob.objects.count(), 1)
        mock_trigger.assert_called_once()

    @patch(TRIGGER, return_value="run")
    def test_different_in_flight_publish_conflicts(self, mock_trigger):
        self._add_rule()
        self._add_version("1.0.0")

        first = self.client.post(self.url, self.body, format="json")
        for change in ({"include_author_orcid_ids": False}, {"release_type": "major"}):
            with self.subTest(change=change):
                second = self.client.post(
                    self.url, {**self.body, **change}, format="json"
                )
                self.assertEqual(second.status_code, 409)
                self.assertEqual(
                    second.data["import_job_id"], str(first.data["import_job_id"])
                )
                self.assertIn("'1.1.0'", second.data["detail"])
        mock_trigger.assert_called_once()

    @patch(TRIGGER, side_effect=RuntimeError("airflow down"))
    def test_trigger_failure_marks_job_failed(self, mock_trigger):
        self._add_rule()

        response = self.client.post(self.url, self.body, format="json")

        self.assertEqual(response.status_code, 503)
        job = ImportJob.objects.get()
        self.assertEqual(job.status, ImportJobStatus.FAILED)
        self.assertNotIn("airflow down", job.error_message)
        self.assertIsNotNone(job.finished_at)
