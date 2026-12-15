from django.contrib.auth import get_user_model
from django.test import TestCase
from jobs.models import Job, JobStage, StageStatus
from mapping.models import (
    DataPartner,
    Dataset,
    Project,
    ScanReport,
    ScanReportTable,
    VisibilityChoices,
)
from rest_framework.test import APIClient


class TestScanReportJobsView(TestCase):
    """Listing a scan report's jobs is limited to users who can view it."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create(username="sam", password="taters")
        self.outsider = User.objects.create(username="gollum", password="precious")

        data_partner = DataPartner.objects.create(name="The Shire")
        dataset = Dataset.objects.create(
            name="Fellowship Dataset",
            visibility=VisibilityChoices.PUBLIC,
            data_partner=data_partner,
        )
        project = Project.objects.create(name="The Fellowship")
        project.members.add(self.user)
        project.datasets.add(dataset)

        self.scan_report = ScanReport.objects.create(
            author=self.user,
            name="Scan Report",
            dataset="Dataset Name",
            visibility=VisibilityChoices.PUBLIC,
            parent_dataset=dataset,
        )
        self.scan_report.editors.add(self.user)

        table = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="Condition Occurrence"
        )
        Job.objects.create(
            scan_report=self.scan_report,
            scan_report_table=table,
            stage=JobStage.objects.get(value="BUILD_CONCEPTS_FROM_DICT"),
            status=StageStatus.objects.get(value="IN_PROGRESS"),
            details="Building concepts",
        )

        self.url = f"/api/v2/scanreports/{self.scan_report.id}/jobs/"
        self.client = APIClient()

    def test_member_can_list_jobs(self):
        self.client.force_authenticate(self.user)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        jobs = response.json()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]["details"], "Building concepts")

    def test_non_member_forbidden(self):
        self.client.force_authenticate(self.outsider)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 403)

    def test_unauthenticated_rejected(self):
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 401)

    def test_missing_scan_report_not_found(self):
        self.client.force_authenticate(self.user)

        response = self.client.get("/api/v2/scanreports/999999/jobs/")

        self.assertEqual(response.status_code, 404)
