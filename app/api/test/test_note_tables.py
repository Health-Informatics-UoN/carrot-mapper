"""
Note and note_nlp table roles: rule generation, the table field mappings API,
and death tables now being identified by role (with the deprecated
death_table API flag).

Uses setUpTestData for OmopTable/OmopField rows and clears the
_get_omop_field cache around the class, for the reasons given on
test_views.TestPersonConceptValidation.
"""

from unittest import mock

from api.serializers import (
    ScanReportTableEditSerializer,
    ScanReportTableListSerializerV2,
)
from data.models import Concept, Vocabulary
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from mapping.models import (
    DataPartner,
    Dataset,
    MappingRule,
    NlpDerivedRecordExclusion,
    NlpLinkSettings,
    OmopField,
    OmopTable,
    Project,
    ScanReport,
    ScanReportConcept,
    ScanReportField,
    ScanReportTable,
    ScanReportTableFieldMapping,
    ScanReportValue,
    TableRole,
    VisibilityChoices,
)
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient, APIRequestFactory
from services.rules import _get_omop_field, save_mapping_rules

OMOP_TABLES = {
    "condition_occurrence": [
        "person_id",
        "condition_start_datetime",
        "condition_end_datetime",
        "condition_concept_id",
        "condition_source_concept_id",
        "condition_source_value",
        "condition_type_concept_id",
    ],
    "death": [
        "person_id",
        "death_datetime",
        "cause_concept_id",
        "cause_source_concept_id",
        "cause_source_value",
    ],
    "note": [
        "note_id",
        "person_id",
        "note_datetime",
        "note_type_concept_id",
        "note_class_concept_id",
        "note_title",
        "note_text",
        "encoding_concept_id",
        "language_concept_id",
        "note_source_value",
        "note_event_id",
        "note_event_field_concept_id",
    ],
    "note_nlp": [
        "note_nlp_id",
        "note_id",
        "section_concept_id",
        "snippet",
        "offset",
        "lexical_variant",
        "note_nlp_concept_id",
        "note_nlp_source_concept_id",
        "nlp_system",
        "nlp_datetime",
        "term_exists",
        "term_temporal",
        "term_modifiers",
    ],
}


def _field(table, name, type_column="VARCHAR"):
    return ScanReportField.objects.create(
        scan_report_table=table,
        name=name,
        description_column="",
        type_column=type_column,
    )


def _concept(concept_id, name, domain_id):
    return Concept.objects.create(
        concept_id=concept_id,
        concept_name=name,
        concept_code=str(concept_id),
        domain_id=domain_id,
        vocabulary_id="SNOMED",
        concept_class_id="Test",
        standard_concept="S",
        valid_start_date="2020-01-01",
        valid_end_date="2099-12-31",
    )


def _add_vocabulary():
    Vocabulary.objects.create(
        vocabulary_id="SNOMED",
        vocabulary_name="SNOMED CT",
        vocabulary_reference="",
        vocabulary_concept_id=44819097,
    )


def _use(table, omop_field, column, **how):
    """Use a note / note_nlp table's column for an OMOP field"""
    return ScanReportTableFieldMapping.objects.create(
        scan_report_table=table,
        omop_field=OmopField.objects.get(
            table__table=table.table_role, field=omop_field
        ),
        source_field=column,
        **how,
    )


class NoteTablesTestBase(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _get_omop_field.cache_clear()

    @classmethod
    def tearDownClass(cls):
        _get_omop_field.cache_clear()
        super().tearDownClass()

    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create(username="merry", password="x")
        Token.objects.create(user=cls.user)
        partner = DataPartner.objects.create(name="Bree")
        dataset = Dataset.objects.create(
            name="Notes", visibility=VisibilityChoices.PUBLIC, data_partner=partner
        )
        cls.project = Project.objects.create(name="Notes")
        cls.project.members.add(cls.user)
        cls.project.datasets.add(dataset)
        cls.scan_report = ScanReport.objects.create(
            author=cls.user,
            name="SR",
            dataset="SR",
            visibility=VisibilityChoices.PUBLIC,
            parent_dataset=dataset,
        )
        cls.scan_report.editors.add(cls.user)

        for table, fields in OMOP_TABLES.items():
            omop_table = OmopTable.objects.create(table=table)
            for name in fields:
                OmopField.objects.create(table=omop_table, field=name)

        # NLP output: one row per extracted SNOMED code
        cls.nlp = ScanReportTable.objects.create(
            scan_report=cls.scan_report, name="nlp.csv", table_role=TableRole.NOTE_NLP
        )
        cls.nlp_person = _field(cls.nlp, "patient_id", "INT")
        cls.nlp_date = _field(cls.nlp, "note_date")
        cls.nlp_code = _field(cls.nlp, "snomed_code")
        cls.nlp_note_ref = _field(cls.nlp, "note_ref")
        cls.nlp_term = _field(cls.nlp, "term")
        cls.nlp_processed = _field(cls.nlp, "processed_on")
        cls.nlp.person_id, cls.nlp.date_event = cls.nlp_person, cls.nlp_date
        cls.nlp.save()

        cls.notes = ScanReportTable.objects.create(
            scan_report=cls.scan_report, name="notes.csv", table_role=TableRole.NOTE
        )
        cls.notes_ref = _field(cls.notes, "note_ref")
        cls.notes_text = _field(cls.notes, "text")

        cls.condition = _concept(920001, "Myocardial infarction", "Condition")
        cls.qualifier = _concept(920002, "Left", "Qualifier Value")  # no OMOP table
        cls.class_concept = _concept(920003, "Clinic letter", "Note Type")

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.user)


class TestNoteNlpRules(NoteTablesTestBase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        _use(cls.nlp, "note_nlp_concept_id", cls.nlp_code, map_values=True)

    def _value_concept(self, concept, value="x"):
        sr_value = ScanReportValue.objects.create(
            scan_report_field=self.nlp_code, value=value, frequency=1
        )
        return ScanReportConcept.objects.create(
            concept=concept,
            content_type=ContentType.objects.get_for_model(ScanReportValue),
            object_id=sr_value.id,
        )

    def _rules(self, rules):
        return {
            (r.omop_field.table.table, r.omop_field.field): r.source_field_id
            for r in rules
        }

    def test_concept_makes_note_nlp_and_domain_rules(self):
        rules = self._rules(save_mapping_rules(self._value_concept(self.condition)))

        code = self.nlp_code.id
        self.assertEqual(rules[("note_nlp", "note_nlp_concept_id")], code)
        self.assertEqual(rules[("note_nlp", "note_nlp_source_concept_id")], code)
        # When the NLP system ran is a field mapping, not the note's date
        self.assertNotIn(("note_nlp", "nlp_datetime"), rules)
        self.assertNotIn(("note_nlp", "person_id"), rules)
        # ...and the derived condition, as on any table
        self.assertEqual(rules[("condition_occurrence", "condition_concept_id")], code)
        self.assertEqual(
            rules[("condition_occurrence", "person_id")], self.nlp_person.id
        )

    def test_concept_without_domain_table_still_makes_note_nlp_rules(self):
        rules = self._rules(save_mapping_rules(self._value_concept(self.qualifier)))

        self.assertEqual(
            set(rules),
            {
                ("note_nlp", "note_nlp_concept_id"),
                ("note_nlp", "note_nlp_source_concept_id"),
            },
        )

    def test_api_accepts_concept_without_domain_table_on_note_nlp_table(self):
        response = self.client.post(
            "/api/v2/scanreports/concepts/",
            {
                "object_id": self.nlp_code.id,
                "concept": self.qualifier.concept_id,
                "content_type": "scanreportfield",
                "table_id": self.nlp.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            MappingRule.objects.filter(
                omop_field__table__table="note_nlp", concept__concept=self.qualifier
            ).count(),
            2,
        )

    def test_term_codes_are_not_results(self):
        # On other tables a measurement's value is copied to value_as_number; here
        # the value is the term's own code
        measurement = _concept(920004, "Blood pressure", "Measurement")
        self.nlp_code.type_column = "INT"
        self.nlp_code.save()
        for name in (
            "measurement_concept_id",
            "measurement_source_concept_id",
            "measurement_source_value",
            "measurement_datetime",
            "person_id",
            "value_as_number",
        ):
            table, _ = OmopTable.objects.get_or_create(table="measurement")
            OmopField.objects.get_or_create(table=table, field=name)

        rules = self._rules(save_mapping_rules(self._value_concept(measurement)))
        self.assertIn(("measurement", "measurement_concept_id"), rules)
        self.assertNotIn(("measurement", "value_as_number"), rules)

        self.nlp.table_role = TableRole.STANDARD
        self.nlp.save()
        rules = self._rules(save_mapping_rules(self._value_concept(measurement, "y")))
        self.assertIn(("measurement", "value_as_number"), rules)

    def test_api_still_rejects_concept_without_domain_table_elsewhere(self):
        standard = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="other.csv"
        )
        field = _field(standard, "code")
        standard.person_id, standard.date_event = (
            _field(standard, "p"),
            _field(standard, "d"),
        )
        standard.save()

        response = self.client.post(
            "/api/v2/scanreports/concepts/",
            {
                "object_id": field.id,
                "concept": self.qualifier.concept_id,
                "content_type": "scanreportfield",
                "table_id": standard.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_death_role_routes_to_death_table(self):
        death = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="deaths.csv", table_role=TableRole.DEATH
        )
        cause = _field(death, "cause")
        death.person_id, death.date_event = _field(death, "p"), _field(death, "d")
        death.save()
        sr_concept = ScanReportConcept.objects.create(
            concept=self.condition,
            content_type=ContentType.objects.get_for_model(ScanReportField),
            object_id=cause.id,
        )

        rules = self._rules(save_mapping_rules(sr_concept))
        self.assertIn(("death", "cause_concept_id"), rules)
        self.assertNotIn(("condition_occurrence", "condition_concept_id"), rules)


class TestDeathTableFlag(NoteTablesTestBase):
    """API clients written before table roles can still use death_table."""

    def _edit(self, table, data):
        serializer = ScanReportTableEditSerializer(table, data=data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        table.refresh_from_db()
        return serializer

    def test_reads_as_the_death_role(self):
        death = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="deaths.csv", table_role=TableRole.DEATH
        )
        other = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="labs.csv"
        )
        self.assertTrue(ScanReportTableListSerializerV2(death).data["death_table"])
        self.assertFalse(ScanReportTableListSerializerV2(other).data["death_table"])

    def test_setting_it_sets_the_role(self):
        table = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="deaths.csv"
        )
        self._edit(table, {"death_table": True})
        self.assertEqual(table.table_role, TableRole.DEATH)
        self._edit(table, {"death_table": False})
        self.assertEqual(table.table_role, TableRole.STANDARD)

    def test_false_leaves_a_standard_table_alone(self):
        table = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="labs.csv"
        )
        self._edit(table, {"death_table": False, "trigger_reuse": False})
        self.assertEqual(table.table_role, TableRole.STANDARD)
        self.assertFalse(table.trigger_reuse)

    def test_must_agree_with_table_role(self):
        table = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="labs.csv"
        )
        serializer = ScanReportTableEditSerializer(
            table, data={"death_table": True, "table_role": "standard"}, partial=True
        )
        self.assertFalse(serializer.is_valid())
        self.assertIn("death_table", serializer.errors)
        # Agreeing values are fine
        self._edit(table, {"death_table": True, "table_role": "death"})
        self.assertEqual(table.table_role, TableRole.DEATH)


class TestConceptLookupFilters(NoteTablesTestBase):
    """The type concept input only looks up concepts in the Type Concept domain."""

    def _lookup(self, **params):
        response = self.client.get("/api/v2/omop/conceptsfilter/", params)
        self.assertEqual(response.status_code, 200)
        return [concept["concept_id"] for concept in response.data["results"]]

    def test_domain_filter(self):
        ehr = _concept(920004, "EHR", "Type Concept")

        self.assertEqual(
            self._lookup(concept_id=ehr.concept_id, domain_id="Type Concept"),
            [ehr.concept_id],
        )
        self.assertEqual(
            self._lookup(
                concept_id=self.condition.concept_id, domain_id="Type Concept"
            ),
            [],
        )
        # Without the filter, concepts in any domain are found
        self.assertEqual(
            self._lookup(concept_id=self.condition.concept_id),
            [self.condition.concept_id],
        )


class TestTypeConceptValidation(NoteTablesTestBase):
    """Only concepts in the Type Concept domain can be a table's type concept."""

    def _edit(self, type_concept):
        serializer = ScanReportTableEditSerializer(
            self.notes, data={"type_concept": type_concept}, partial=True
        )
        if serializer.is_valid():
            serializer.save()
        self.notes.refresh_from_db()
        return serializer.errors

    def test_type_concept_can_be_set_and_cleared(self):
        ehr = _concept(32817, "EHR", "Type Concept")
        self.assertEqual(self._edit(ehr.concept_id), {})
        self.assertEqual(self.notes.type_concept_id, ehr.concept_id)
        self.assertEqual(self._edit(None), {})
        self.assertIsNone(self.notes.type_concept_id)

    def test_concepts_of_other_domains_are_rejected(self):
        male = _concept(8507, "MALE", "Gender")
        response = self.client.patch(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/",
            {"type_concept": male.concept_id},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        message = "8507 (MALE) is in the Gender domain, not Type Concept."
        self.assertEqual(
            response.json(),
            {"type_concept": [message], "detail": f"type_concept: {message}"},
        )
        self.notes.refresh_from_db()
        self.assertIsNone(self.notes.type_concept_id)

    def test_unknown_concepts_are_rejected(self):
        self.assertIn("type_concept", self._edit(123))


class TestTableFieldMappingsApi(NoteTablesTestBase):
    def _url(self, table):
        return f"/api/v2/scanreports/{self.scan_report.id}/tables/{table.id}/field-mappings/"

    def _put(self, table, body):
        return self.client.put(self._url(table), body, format="json")

    def test_put_and_get_note_mappings(self):
        body = [
            {"omop_field": "note_id", "source_field": self.notes_ref.id},
            {"omop_field": "note_text", "source_field": self.notes_text.id},
            {
                "omop_field": "note_class_concept_id",
                "constant_value": str(self.class_concept.concept_id),
            },
        ]
        response = self._put(self.notes, body)
        self.assertEqual(response.status_code, 200, response.content)

        listed = self.client.get(self._url(self.notes)).json()
        self.assertEqual(
            listed["mappings"],
            [
                {
                    "omop_field": "note_class_concept_id",
                    "source_field": None,
                    "source_field_name": None,
                    "constant_value": str(self.class_concept.concept_id),
                    "concept_name": "Clinic letter",
                    "map_values": False,
                    "vocabulary_id": None,
                },
                {
                    "omop_field": "note_id",
                    "source_field": self.notes_ref.id,
                    "source_field_name": "note_ref",
                    "constant_value": None,
                    "concept_name": None,
                    "map_values": False,
                    "vocabulary_id": None,
                },
                {
                    "omop_field": "note_text",
                    "source_field": self.notes_text.id,
                    "source_field_name": "text",
                    "constant_value": None,
                    "concept_name": None,
                    "map_values": False,
                    "vocabulary_id": None,
                },
            ],
        )
        # The fields the note role can map, for building the form
        fields = {f["omop_field"]: f for f in listed["fields"]}
        self.assertEqual(
            fields["note_id"],
            {
                "omop_field": "note_id",
                "required": True,
                "source": True,
                "constant": False,
                "concept": False,
                "values": False,
                "vocabulary": False,
                "multiple": False,
                "date": False,
            },
        )
        self.assertTrue(fields["language_concept_id"]["concept"])
        self.assertNotIn("lexical_variant", fields)

        # PUT replaces the whole set
        body[2] = {"omop_field": "note_title", "constant_value": "Letter"}
        self.assertEqual(self._put(self.notes, body).status_code, 200)
        self.assertEqual(
            sorted(
                m["omop_field"]
                for m in self.client.get(self._url(self.notes)).json()["mappings"]
            ),
            ["note_id", "note_text", "note_title"],
        )

    def test_note_nlp_constant_text_field(self):
        response = self._put(
            self.nlp,
            [
                {"omop_field": "note_id", "source_field": self.nlp_note_ref.id},
                {"omop_field": "lexical_variant", "source_field": self.nlp_term.id},
                {"omop_field": "nlp_datetime", "source_field": self.nlp_processed.id},
                {"omop_field": "nlp_system", "constant_value": "MedCAT 1.12"},
                {
                    "omop_field": "note_nlp_concept_id",
                    "source_field": self.nlp_code.id,
                    "map_values": True,
                },
            ],
        )
        self.assertEqual(response.status_code, 200, response.content)

    def test_validation_errors(self):
        required = [
            {"omop_field": "note_id", "source_field": self.notes_ref.id},
            {"omop_field": "note_text", "source_field": self.notes_text.id},
        ]
        cases = {
            "field not allowed for role": {
                "omop_field": "lexical_variant",
                "constant_value": "x",
            },
            "both source and constant": {
                "omop_field": "note_title",
                "source_field": self.notes_text.id,
                "constant_value": "x",
            },
            "neither source nor constant": {"omop_field": "note_title"},
            "unknown concept": {
                "omop_field": "language_concept_id",
                "constant_value": "123",
            },
            "concept field from source": {
                "omop_field": "language_concept_id",
                "source_field": self.notes_text.id,
            },
            "key field as constant": {
                "omop_field": "note_event_id",
                "constant_value": "1",
            },
            "source field of another table": {
                "omop_field": "note_title",
                "source_field": self.nlp_term.id,
            },
        }
        for name, item in cases.items():
            with self.subTest(name):
                response = self._put(self.notes, required + [item])
                self.assertEqual(response.status_code, 400, response.content)

        missing = self._put(self.notes, required[:1])
        self.assertEqual(
            missing.json(),
            {
                "detail": "Required fields missing: note_text.",
                "missing_required": ["note_text"],
            },
        )
        # Validation errors come back as one readable message for the client
        unknown = self._put(
            self.notes,
            required + [{"omop_field": "language_concept_id", "constant_value": "123"}],
        )
        self.assertEqual(
            unknown.json()["detail"],
            "constant_value: 'language_concept_id': '123' is not a known concept id.",
        )
        self.assertFalse(ScanReportTableFieldMapping.objects.exists())

    def test_standard_table_has_no_field_mappings(self):
        standard = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="s.csv"
        )
        response = self._put(standard, [])
        self.assertEqual(response.status_code, 400)

    def test_changing_role_clears_field_mappings(self):
        from api.serializers import ScanReportTableEditSerializer

        self._put(
            self.notes,
            [
                {"omop_field": "note_id", "source_field": self.notes_ref.id},
                {"omop_field": "note_text", "source_field": self.notes_text.id},
            ],
        )
        serializer = ScanReportTableEditSerializer(
            self.notes,
            data={"table_role": TableRole.NOTE},
            partial=True,
            context={"request": APIRequestFactory().patch("/")},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.assertEqual(self.notes.field_mappings.count(), 2)

        serializer = ScanReportTableEditSerializer(
            self.notes,
            data={"table_role": TableRole.STANDARD},
            partial=True,
            context={"request": APIRequestFactory().patch("/")},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.assertEqual(self.notes.field_mappings.count(), 0)


class TestNoteTableExportStatus(NoteTablesTestBase):
    """
    Note tables are built from field mappings rather than mapping rules, so the
    API says why one would be left out of the exported rules.
    """

    def _field_mappings(self, table):
        return self.client.get(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{table.id}/field-mappings/"
        ).json()

    def _note_tables(self):
        response = self.client.get(
            f"/api/v2/scanreports/{self.scan_report.id}/note-tables/"
        )
        self.assertEqual(response.status_code, 200, response.content)
        return {table["name"]: table for table in response.json()}

    def _map_notes(self):
        self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/field-mappings/",
            [
                {"omop_field": "note_id", "source_field": self.notes_ref.id},
                {"omop_field": "note_text", "source_field": self.notes_text.id},
            ],
            format="json",
        )

    def test_note_table_lists_what_is_missing(self):
        problems = self._field_mappings(self.notes)["export_problems"]
        self.assertEqual(
            [problem["where"] for problem in problems],
            ["table", "table", "fields", "fields", "table"],
        )
        # A type concept is worth setting, but the notes are exported without it
        self.assertEqual(
            [problem["blocking"] for problem in problems], [True] * 4 + [False]
        )
        self.assertIn("type concept", problems[4]["message"])
        self.assertIn("Person ID", problems[0]["message"])
        self.assertIn("Date Event", problems[1]["message"])
        self.assertIn("note_id", problems[2]["message"])
        self.assertIn("note_text", problems[3]["message"])

    def _complete_notes(self):
        self._map_notes()
        self.notes.person_id = _field(self.notes, "person_id", "INT")
        self.notes.date_event = _field(self.notes, "note_date")
        self.notes.type_concept = _concept(32831, "EHR note", "Type Concept")
        self.notes.save()

    def _put_nlp_settings(self, body):
        response = self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.nlp.id}/nlp-settings/",
            body,
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)

    def _complete_nlp(self):
        """Everything a Note NLP table needs other than its field mappings"""
        self._complete_notes()
        self.nlp.type_concept = _concept(32858, "NLP", "Type Concept")
        self.nlp.save()
        self._put_nlp_settings({"all_terms_apply": True})

    def test_note_table_ready(self):
        self._complete_notes()
        self.assertEqual(self._field_mappings(self.notes)["export_problems"], [])

    def _map_nlp(self, term):
        response = self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.nlp.id}/field-mappings/",
            [
                {"omop_field": "note_id", "source_field": self.nlp_note_ref.id},
                {"omop_field": "lexical_variant", "source_field": self.nlp_term.id},
                {"omop_field": "nlp_datetime", "source_field": self.nlp_processed.id},
                {
                    "omop_field": "note_nlp_concept_id",
                    "source_field": self.nlp_code.id,
                    **term,
                },
            ],
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_nlp_table_needs_its_term_field(self):
        self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.nlp.id}/field-mappings/",
            [{"omop_field": "note_id", "source_field": self.nlp_note_ref.id}],
            format="json",
        )  # refused: required fields missing
        problems = self._field_mappings(self.nlp)["export_problems"]
        self.assertEqual(
            [problem["where"] for problem in problems],
            ["fields"] * 4 + ["terms", "notes", "table"],
        )

    def _nlp_problems(self):
        return {
            problem["where"]: problem["blocking"]
            for problem in self._field_mappings(self.nlp)["export_problems"]
        }

    def test_nlp_table_needs_its_terms_checked(self):
        self._complete_nlp()
        self._map_nlp({"map_values": True})
        self.assertNotIn("terms", self._nlp_problems())

        self._put_nlp_settings({"all_terms_apply": False})
        self.assertTrue(self._nlp_problems()["terms"])

        negated = _field(self.nlp, "negated")
        self._put_nlp_settings(
            {"exclusions": [{"source_field": negated.id, "excluded_values": ["true"]}]}
        )
        self.assertNotIn("terms", self._nlp_problems())

    def test_nlp_table_needs_a_note_table(self):
        self._complete_nlp()
        self._map_nlp({"map_values": True})
        self.assertNotIn("notes", self._nlp_problems())

        # The notes aren't exported without a date, so nor are their terms
        self.notes.date_event = None
        self.notes.save()
        self.assertTrue(self._nlp_problems()["notes"])

    @mock.patch("files.views.worker_service.trigger_rules_export")
    @mock.patch("files.views.scan_report_has_person_mapping", return_value=True)
    def test_json_v2_leaves_out_unfinished_note_tables(self, _, mock_trigger):
        def request(file_type):
            return self.client.post(
                f"/api/v2/scanreports/{self.scan_report.id}/rules/downloads/",
                {"scan_report_id": self.scan_report.id, "file_type": file_type},
                format="json",
            )

        # The rest of the rules are exported, and the response says what isn't
        response = request("application/json_v2")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(
            response.json()["warning"],
            "These note tables are left out of the rules until they're finished: "
            "nlp.csv, notes.csv (some required fields are incomplete).",
        )
        self.assertEqual(mock_trigger.call_count, 1)
        # The other formats have no notes, so nothing to warn about
        response = request("text/csv")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.content, b"")

        self._complete_nlp()
        self._map_nlp({"map_values": True})
        self.assertEqual(
            request("application/json_v2").json()["warning"],
            "These note tables are left out of the rules until they're finished: "
            "nlp.csv (no term codes are mapped to concepts yet).",
        )
        _add_vocabulary()
        self._map_nlp({"vocabulary_id": "SNOMED"})
        response = request("application/json_v2")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.content, b"")  # nothing left out

        self.notes.table_role = TableRole.STANDARD
        self.notes.save()
        self.assertEqual(
            request("application/json_v2").json()["warning"],
            "These note tables are left out of the rules until they're finished: "
            "nlp.csv (no Note table is ready for their terms).",
        )

    @mock.patch("api.views.worker_service.trigger_auto_mapping")
    def test_tables_need_person_id_and_date_event_to_be_saved(self, mock_trigger):
        url = f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/"
        person, date = _field(self.notes, "p"), _field(self.notes, "d")
        for body in (
            {"table_role": "standard"},
            {"person_id": person.id},
            {"person_id": person.id, "date_event": None},
        ):
            with self.subTest(body):
                response = self.client.patch(url, body, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(
                    response.json()["detail"], "Some required fields are incomplete."
                )
        self.notes.refresh_from_db()
        self.assertEqual(self.notes.table_role, TableRole.NOTE)  # nothing saved
        mock_trigger.assert_not_called()

        response = self.client.patch(
            url, {"person_id": person.id, "date_event": date.id}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        mock_trigger.assert_called_once()

    def test_long_values_are_reported(self):
        self._complete_notes()
        title = _field(self.notes, "title")
        _use(self.notes, "note_title", title)
        ScanReportValue.objects.create(
            scan_report_field=title, value="x" * 250, frequency=1
        )
        self.assertEqual(self._field_mappings(self.notes)["export_problems"], [])

        ScanReportValue.objects.create(
            scan_report_field=title, value="x" * 251, frequency=1
        )
        [problem] = self._field_mappings(self.notes)["export_problems"]
        self.assertIn("up to 251 characters, and the limit is 250", problem["message"])
        self.assertFalse(problem["blocking"])

    def test_nlp_table_needs_term_concepts(self):
        self._complete_nlp()
        self._map_nlp({"map_values": True})
        problems = self._field_mappings(self.nlp)["export_problems"]
        self.assertEqual([problem["where"] for problem in problems], ["values"])
        self.assertIn("snomed_code", problems[0]["message"])
        self.assertIn("have them looked up", problems[0]["message"])

        value = ScanReportValue.objects.create(
            scan_report_field=self.nlp_code, value="22298006", frequency=1
        )
        save_mapping_rules(
            ScanReportConcept.objects.create(
                concept=self.condition,
                content_type=ContentType.objects.get_for_model(ScanReportValue),
                object_id=value.id,
            )
        )
        problems = self._field_mappings(self.nlp)["export_problems"]
        self.assertNotIn("values", [problem["where"] for problem in problems])

    def test_nlp_term_codes_from_a_vocabulary(self):
        self._complete_nlp()
        Vocabulary.objects.create(
            vocabulary_id="SNOMED",
            vocabulary_name="SNOMED CT",
            vocabulary_reference="",
            vocabulary_concept_id=44819097,
        )
        listed = self._map_nlp({"vocabulary_id": "SNOMED"})
        term = next(
            m for m in listed["mappings"] if m["omop_field"] == "note_nlp_concept_id"
        )
        self.assertEqual(term["vocabulary_id"], "SNOMED")
        self.assertEqual(term["source_field_name"], "snomed_code")
        self.assertFalse(term["map_values"])
        # Transform finds the concepts, so none need mapping in Mapper
        self.assertEqual(listed["export_problems"], [])
        fields = {f["omop_field"]: f for f in listed["fields"]}
        self.assertTrue(fields["note_nlp_concept_id"]["vocabulary"])
        self.assertFalse(fields["section_concept_id"]["vocabulary"])

        # Hand-mapped concepts on the column still give the usual rules
        value = ScanReportValue.objects.create(
            scan_report_field=self.nlp_code, value="22298006", frequency=1
        )
        rules = save_mapping_rules(
            ScanReportConcept.objects.create(
                concept=self.condition,
                content_type=ContentType.objects.get_for_model(ScanReportValue),
                object_id=value.id,
            )
        )
        tables = {rule.omop_field.table.table for rule in rules}
        self.assertEqual(tables, {"note_nlp", "condition_occurrence"})

    def test_vocabulary_validation(self):
        url = f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.nlp.id}/field-mappings/"
        base = [
            {"omop_field": "note_id", "source_field": self.nlp_note_ref.id},
            {"omop_field": "lexical_variant", "source_field": self.nlp_term.id},
            {"omop_field": "nlp_datetime", "source_field": self.nlp_processed.id},
        ]
        cases = {
            "unknown vocabulary": {
                "omop_field": "note_nlp_concept_id",
                "source_field": self.nlp_code.id,
                "vocabulary_id": "NOPE",
            },
            "no column": {
                "omop_field": "note_nlp_concept_id",
                "vocabulary_id": "SNOMED",
            },
            "not the term field": {
                "omop_field": "section_concept_id",
                "source_field": self.nlp_code.id,
                "vocabulary_id": "SNOMED",
            },
        }
        Vocabulary.objects.create(
            vocabulary_id="SNOMED",
            vocabulary_name="SNOMED CT",
            vocabulary_reference="",
            vocabulary_concept_id=44819097,
        )
        for case, item in cases.items():
            with self.subTest(case):
                response = self.client.put(url, base + [item], format="json")
                self.assertEqual(response.status_code, 400, response.content)

    def test_value_mapping_changes_wait_for_a_running_job(self):
        from jobs.models import Job, StageStatus

        Job.objects.create(
            scan_report_table=self.notes,
            status=StageStatus.objects.filter(value="IN_PROGRESS").first(),
        )
        url = f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/field-mappings/"
        columns = [
            {"omop_field": "note_id", "source_field": self.notes_ref.id},
            {"omop_field": "note_text", "source_field": self.notes_text.id},
        ]
        # Columns and fixed values don't touch rules, so they can still be saved
        response = self.client.put(url, columns, format="json")
        self.assertEqual(response.status_code, 200, response.content)

        # Mapping a column's values rebuilds its concepts' rules: that waits
        response = self.client.put(
            url,
            columns
            + [
                {
                    "omop_field": "note_class_concept_id",
                    "source_field": self.notes_text.id,
                    "map_values": True,
                }
            ],
            format="json",
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("Auto-mapping is running", response.json()["detail"])
        self.assertFalse(self.notes.field_mappings.filter(map_values=True).exists())

    def test_note_tables_endpoint(self):
        self._map_notes()
        ScanReportTable.objects.create(scan_report=self.scan_report, name="other.csv")
        tables = self._note_tables()
        self.assertEqual(sorted(tables), ["nlp.csv", "notes.csv"])
        notes = tables["notes.csv"]
        self.assertEqual(notes["table_role"], TableRole.NOTE)
        self.assertEqual(
            [(m["omop_field"], m["source_field_name"]) for m in notes["mappings"]],
            [("note_id", "note_ref"), ("note_text", "text")],
        )
        self.assertIn("Person ID", notes["export_problems"][0]["message"])


class TestNlpSettingsApi(NoteTablesTestBase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.nlp_negated = _field(cls.nlp, "negated")
        cls.nlp_experiencer = _field(cls.nlp, "experiencer")
        cls.note_domain = _concept(920010, "Note", "Metadata")
        cls.derived = _concept(920011, "Has NLP finding", "Relationship")
        cls.derived_reverse = _concept(920012, "NLP finding of", "Relationship")

    def _url(self, table):
        return (
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{table.id}/nlp-settings/"
        )

    def _put(self, table, body):
        return self.client.put(self._url(table), body, format="json")

    def _body(self, **overrides):
        body = {
            "source_domain_concept": self.note_domain.concept_id,
            "relationship_concept": self.derived.concept_id,
            "reverse_relationship_concept": self.derived_reverse.concept_id,
            "exclusions": [
                {
                    "source_field": self.nlp_negated.id,
                    "excluded_values": ["true", " 1 ", "1"],
                },
                {
                    "source_field": self.nlp_experiencer.id,
                    "excluded_values": ["family"],
                },
            ],
        }
        body.update(overrides)
        return body

    def test_empty_settings(self):
        self.assertEqual(
            self.client.get(self._url(self.nlp)).json(),
            {
                "source_domain_concept": None,
                "relationship_concept": None,
                "reverse_relationship_concept": None,
                "exclusions": [],
                "all_terms_apply": False,
            },
        )

    def test_all_terms_apply_or_exclusions(self):
        both = self._body(all_terms_apply=True)
        self.assertEqual(self._put(self.nlp, both).status_code, 400)

        # Only what's given changes
        self.assertEqual(self._put(self.nlp, self._body()).status_code, 200)
        response = self._put(self.nlp, {"all_terms_apply": True})
        self.assertEqual(response.status_code, 200, response.content)
        settings = self.client.get(self._url(self.nlp)).json()
        self.assertTrue(settings["all_terms_apply"])
        self.assertEqual(settings["exclusions"], [])
        self.assertEqual(settings["relationship_concept"]["concept_id"], 920011)

        # Choosing terms to leave out replaces the answer
        exclusions = self._body()["exclusions"]
        self._put(self.nlp, {"exclusions": exclusions})
        settings = self.client.get(self._url(self.nlp)).json()
        self.assertFalse(settings["all_terms_apply"])
        self.assertEqual(len(settings["exclusions"]), 2)

    def test_put_and_get(self):
        response = self._put(self.nlp, self._body())
        self.assertEqual(response.status_code, 200, response.content)

        settings = self.client.get(self._url(self.nlp)).json()
        self.assertEqual(
            settings["relationship_concept"],
            {"concept_id": 920011, "concept_name": "Has NLP finding"},
        )
        self.assertEqual(
            settings["exclusions"],
            [
                {
                    "source_field": self.nlp_experiencer.id,
                    "source_field_name": "experiencer",
                    "excluded_values": ["family"],
                },
                {
                    "source_field": self.nlp_negated.id,
                    "source_field_name": "negated",
                    "excluded_values": ["true", "1"],  # trimmed, deduplicated
                },
            ],
        )

        # PUT replaces everything; links can be turned off
        response = self._put(
            self.nlp,
            self._body(
                source_domain_concept=None,
                relationship_concept=None,
                reverse_relationship_concept=None,
                exclusions=[],
            ),
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(
            NlpLinkSettings.objects.get(scan_report_table=self.nlp).is_complete
        )
        self.assertFalse(NlpDerivedRecordExclusion.objects.exists())

    def test_validation_errors(self):
        cases = {
            "partial link": self._body(reverse_relationship_concept=None),
            "unknown concept": self._body(relationship_concept=123),
            "field of another table": self._body(
                exclusions=[
                    {"source_field": self.notes_text.id, "excluded_values": ["x"]}
                ]
            ),
            "no values": self._body(
                exclusions=[
                    {"source_field": self.nlp_negated.id, "excluded_values": [" "]}
                ]
            ),
            "same field twice": self._body(
                exclusions=[
                    {"source_field": self.nlp_negated.id, "excluded_values": ["a"]},
                    {"source_field": self.nlp_negated.id, "excluded_values": ["b"]},
                ]
            ),
        }
        for name, body in cases.items():
            with self.subTest(name):
                response = self._put(self.nlp, body)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertTrue(response.json()["detail"])
        self.assertFalse(NlpLinkSettings.objects.exists())

    def test_only_note_nlp_tables(self):
        response = self._put(self.notes, self._body(exclusions=[]))
        self.assertEqual(response.status_code, 400)

    def test_viewers_cannot_change_settings(self):
        viewer = get_user_model().objects.create(username="pippin", password="x")
        self.scan_report.viewers.add(viewer)
        self.project.members.add(viewer)
        self.client.force_authenticate(viewer)

        self.assertEqual(self.client.get(self._url(self.nlp)).status_code, 200)
        self.assertEqual(self._put(self.nlp, self._body()).status_code, 403)

    def test_changing_role_clears_nlp_settings(self):
        from api.serializers import ScanReportTableEditSerializer

        self._put(self.nlp, self._body())
        serializer = ScanReportTableEditSerializer(
            self.nlp,
            data={"table_role": TableRole.STANDARD},
            partial=True,
            context={"request": APIRequestFactory().patch("/")},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()

        self.assertFalse(NlpLinkSettings.objects.exists())
        self.assertFalse(NlpDerivedRecordExclusion.objects.exists())


class TestTableRoleDatabaseDefault(TestCase):
    def test_raw_insert_without_role_is_standard(self):
        """
        Scan report tables are created with raw SQL when an upload is processed
        (Airflow's SR_processing), which doesn't set table_role.
        """
        from django.db import connection

        user = get_user_model().objects.create(username="sam", password="x")
        partner = DataPartner.objects.create(name="Shire")
        dataset = Dataset.objects.create(
            name="Upload", visibility=VisibilityChoices.PUBLIC, data_partner=partner
        )
        scan_report = ScanReport.objects.create(
            author=user, name="SR", dataset="SR", parent_dataset=dataset
        )
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO mapping_scanreporttable (scan_report_id, name, created_at, updated_at, trigger_reuse)
                VALUES (%s, 'condition_occurrence', NOW(), NOW(), TRUE)
                RETURNING id
                """,
                [scan_report.id],
            )
            table_id = cursor.fetchone()[0]

        self.assertEqual(
            ScanReportTable.objects.get(id=table_id).table_role, TableRole.STANDARD
        )


class TestValueMappedConceptFields(NoteTablesTestBase):
    """A note concept field whose concepts come from a column's values."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.note_type = _field(cls.notes, "note_type")
        cls.notes.person_id = _field(cls.notes, "patient_id", "INT")
        cls.notes.date_event = _field(cls.notes, "note_date")
        cls.notes.save()
        cls.outpatient = ScanReportValue.objects.create(
            scan_report_field=cls.note_type, value="Outpatient note", frequency=10
        )
        cls.discharge = ScanReportValue.objects.create(
            scan_report_field=cls.note_type, value="Discharge summary", frequency=3
        )
        # Note class concepts aren't in a domain with an OMOP table
        cls.outpatient_class = _concept(920101, "Outpatient note", "Note Type")
        cls.discharge_class = _concept(920102, "Discharge summary", "Note Type")

    def _fields_url(self):
        return f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/field-mappings/"

    def _put_fields(self, class_mapping):
        return self.client.put(
            self._fields_url(),
            [
                {"omop_field": "note_id", "source_field": self.notes_ref.id},
                {"omop_field": "note_text", "source_field": self.notes_text.id},
                {"omop_field": "note_class_concept_id", **class_mapping},
            ],
            format="json",
        )

    def _map_value(self, value, concept):
        return self.client.post(
            "/api/v2/scanreports/concepts/",
            {
                "object_id": value.id,
                "concept": concept.concept_id,
                "content_type": "scanreportvalue",
                "table_id": self.notes.id,
            },
            format="json",
        )

    def _class_rules(self):
        return MappingRule.objects.filter(
            omop_field__table__table="note", omop_field__field="note_class_concept_id"
        )

    def test_map_values_mapping_and_progress(self):
        response = self._put_fields(
            {"source_field": self.note_type.id, "map_values": True}
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            self._map_value(self.outpatient, self.outpatient_class).status_code, 201
        )

        listed = self.client.get(self._fields_url()).json()
        mapping = next(
            m for m in listed["mappings"] if m["omop_field"] == "note_class_concept_id"
        )
        self.assertEqual(
            mapping,
            {
                "omop_field": "note_class_concept_id",
                "source_field": self.note_type.id,
                "constant_value": None,
                "concept_name": None,
                "map_values": True,
                "vocabulary_id": None,
                "source_field_name": "note_type",
                "values_total": 2,
                "values_mapped": 1,
            },
        )
        fields = {f["omop_field"]: f for f in listed["fields"]}
        self.assertTrue(fields["note_class_concept_id"]["values"])
        # note_event_id takes an id given in the CDM, so it can't be mapped
        self.assertNotIn("note_event_id", fields)
        self.assertNotIn("note_event_field_concept_id", fields)
        self.assertFalse(fields["note_text"]["values"])

    def test_value_concepts_fill_the_field_only(self):
        self._put_fields({"source_field": self.note_type.id, "map_values": True})

        response = self._map_value(self.outpatient, self.outpatient_class)
        self.assertEqual(response.status_code, 201, response.content)

        rules = MappingRule.objects.filter(concept__object_id=self.outpatient.id)
        self.assertEqual(
            [
                (r.omop_field.table.table, r.omop_field.field, r.source_field_id)
                for r in rules
            ],
            [("note", "note_class_concept_id", self.note_type.id)],
        )

    def test_one_concept_per_value_and_no_field_level_concepts(self):
        self._put_fields({"source_field": self.note_type.id, "map_values": True})
        self._map_value(self.outpatient, self.outpatient_class)

        second = self._map_value(self.outpatient, self.discharge_class)
        self.assertEqual(second.status_code, 400)
        self.assertIn("can only have one concept", second.json()["detail"])

        field_level = self.client.post(
            "/api/v2/scanreports/concepts/",
            {
                "object_id": self.note_type.id,
                "concept": self.outpatient_class.concept_id,
                "content_type": "scanreportfield",
                "table_id": self.notes.id,
            },
            format="json",
        )
        self.assertEqual(field_level.status_code, 400)
        self.assertIn("map a concept to each value", field_level.json()["detail"])

    def test_rules_follow_the_mapping_being_switched(self):
        # Concepts mapped before the column is chosen get their rules when it is
        concept = ScanReportConcept.objects.create(
            concept=self.discharge_class,
            content_type=ContentType.objects.get_for_model(ScanReportValue),
            object_id=self.discharge.id,
        )
        self.assertFalse(self._class_rules().exists())

        self._put_fields({"source_field": self.note_type.id, "map_values": True})
        self.assertEqual(
            list(self._class_rules().values_list("concept_id", flat=True)), [concept.id]
        )

        # ...and lose them when it stops filling the field
        self._put_fields({"constant_value": str(self.outpatient_class.concept_id)})
        self.assertFalse(self._class_rules().exists())

    def test_validation(self):
        cases = {
            "field without values option": [
                {"omop_field": "note_id", "source_field": self.notes_ref.id},
                {
                    "omop_field": "note_text",
                    "source_field": self.note_type.id,
                    "map_values": True,
                },
            ],
            "no column": [
                {"omop_field": "note_id", "source_field": self.notes_ref.id},
                {"omop_field": "note_text", "source_field": self.notes_text.id},
                {"omop_field": "note_class_concept_id", "map_values": True},
            ],
            "column used twice": [
                {"omop_field": "note_id", "source_field": self.notes_ref.id},
                {"omop_field": "note_text", "source_field": self.notes_text.id},
                {
                    "omop_field": "note_class_concept_id",
                    "source_field": self.note_type.id,
                    "map_values": True,
                },
                {
                    "omop_field": "language_concept_id",
                    "source_field": self.note_type.id,
                    "map_values": True,
                },
            ],
        }
        for name, body in cases.items():
            with self.subTest(name):
                response = self.client.put(self._fields_url(), body, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertTrue(response.json()["detail"])


class TestColumnUses(NoteTablesTestBase):
    """
    What each column of a note / note_nlp table is used for, and that concepts
    can only be mapped, and only give rules, where a column's use calls for it.
    """

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.notes_person = _field(cls.notes, "patient_id", "INT")
        cls.note_type = _field(cls.notes, "note_type")
        cls.diagnosis = _field(cls.notes, "diagnosis")
        cls.notes.person_id = cls.notes_person
        cls.notes.date_event = _field(cls.notes, "note_date")
        cls.notes.type_concept = _concept(32831, "EHR note", "Type Concept")
        cls.notes.save()
        cls.negated = _field(cls.nlp, "negated")

    def _put(self, column, uses=(), **body):
        table_id = column.scan_report_table_id
        return self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{table_id}/fields/{column.id}/uses/",
            {"uses": list(uses), **body},
            format="json",
        )

    def _patch_fixed(self, table, body):
        return self.client.patch(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{table.id}/field-mappings/",
            body,
            format="json",
        )

    def _add_concept(self, column, concept=None, level="value"):
        target = column
        if level == "value":
            target = ScanReportValue.objects.create(
                scan_report_field=column, value="x", frequency=1
            )
        return self.client.post(
            "/api/v2/scanreports/concepts/",
            {
                "object_id": target.id,
                "concept": (concept or self.condition).concept_id,
                "content_type": f"scanreport{level}",
                "table_id": column.scan_report_table_id,
            },
            format="json",
        )

    def _rule_tables(self, column):
        return set(
            MappingRule.objects.filter(source_field=column).values_list(
                "omop_field__table__table", flat=True
            )
        )

    def _uses(self, response):
        return {
            m["omop_field"]: m["source_field_name"] for m in response.json()["mappings"]
        }

    def _column(self, response, column):
        return next(c for c in response.json()["columns"] if c["id"] == column.id)

    def test_uses_are_saved_one_column_at_a_time(self):
        # Required fields can still be missing: the response says which
        response = self._put(self.notes_text, [{"omop_field": "note_text"}])
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            [p["message"] for p in response.json()["export_problems"]],
            [
                "No column is used for note_id. Choose the column holding each note's key."
            ],
        )
        response = self._put(self.notes_ref, [{"omop_field": "note_id"}])
        self.assertEqual(
            self._uses(response), {"note_id": "note_ref", "note_text": "text"}
        )
        self.assertEqual(response.json()["export_problems"], [])

        # A column can have more than one use, and they're replaced together
        response = self._put(
            self.note_type,
            [
                {"omop_field": "note_class_concept_id", "map_values": True},
                {"omop_field": "note_source_value"},
            ],
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(len(self._uses(response)), 4)
        response = self._put(self.note_type, [{"omop_field": "note_title"}])
        self.assertEqual(
            self._uses(response),
            {"note_id": "note_ref", "note_text": "text", "note_title": "note_type"},
        )

        # Choosing a field another column fills moves it
        response = self._put(self.diagnosis, [{"omop_field": "note_title"}])
        self.assertEqual(self._uses(response)["note_title"], "diagnosis")

        response = self._put(self.diagnosis, [])
        self.assertNotIn("note_title", self._uses(response))

    def test_locked_columns_take_no_concepts(self):
        self._put(self.notes_text, [{"omop_field": "note_text"}])
        _use(self.nlp, "lexical_variant", self.nlp_term)
        _use(self.nlp, "note_nlp_concept_id", self.nlp_code, map_values=True)
        cases = {
            self.notes_text: "is copied to note_text",
            self.notes_person: "is this table's Person ID",
            self.diagnosis: "isn't used",
            self.nlp_term: "is copied to lexical_variant",
            self.negated: "isn't used",
        }
        for column, reason in cases.items():
            for level in ("value", "field"):
                with self.subTest(column=column.name, level=level):
                    response = self._add_concept(column, level=level)
                    self.assertEqual(response.status_code, 400, response.content)
                    self.assertIn(reason, response.json()["detail"])
        # The lock goes by the column's own table, whatever table is claimed
        standard = ScanReportTable.objects.create(
            scan_report=self.scan_report,
            name="other.csv",
            person_id=self.notes_person,
            date_event=self.notes_person,
        )
        response = self.client.post(
            "/api/v2/scanreports/concepts/",
            {
                "object_id": self.notes_text.id,
                "concept": self.condition.concept_id,
                "content_type": "scanreportfield",
                "table_id": standard.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(ScanReportConcept.objects.exists())
        self.assertFalse(MappingRule.objects.exists())

        self.assertEqual(self._add_concept(self.nlp_code).status_code, 201)

    def test_map_to_concepts_works_as_on_a_standard_table(self):
        response = self._put(self.diagnosis, map_to_concepts=True)
        self.assertEqual(response.status_code, 200, response.content)
        for level in ("value", "field"):
            self.assertEqual(
                self._add_concept(self.diagnosis, level=level).status_code, 201
            )
        self.assertEqual(self._rule_tables(self.diagnosis), {"condition_occurrence"})

    def test_rules_follow_a_columns_use(self):
        self._put(self.diagnosis, map_to_concepts=True)
        self._add_concept(self.diagnosis)

        # Concepts are kept, without rules, while the column is used otherwise
        response = self._put(self.diagnosis, [{"omop_field": "note_title"}])
        self.assertEqual(self._rule_tables(self.diagnosis), set())
        column = self._column(response, self.diagnosis)
        self.assertFalse(column["takes_concepts"])
        self.assertEqual(column["values_mapped"], 1)

        self._put(
            self.diagnosis,
            [{"omop_field": "note_class_concept_id", "map_values": True}],
        )
        self.assertEqual(self._rule_tables(self.diagnosis), {"note"})

        response = self._put(self.diagnosis, map_to_concepts=True)
        self.assertEqual(self._rule_tables(self.diagnosis), {"condition_occurrence"})
        self.assertTrue(self._column(response, self.diagnosis)["takes_concepts"])

    def test_concepts_from_before_the_role_give_no_rules(self):
        table = ScanReportTable.objects.create(
            scan_report=self.scan_report, name="letters.csv"
        )
        body = _field(table, "body")
        table.person_id, table.date_event = _field(table, "p"), _field(table, "d")
        table.save()
        self.assertEqual(self._add_concept(body).status_code, 201)

        def switch(role):
            serializer = ScanReportTableEditSerializer(
                table, data={"table_role": role}, partial=True
            )
            serializer.is_valid(raise_exception=True)
            serializer.save()

        switch(TableRole.NOTE)
        self.assertEqual(save_mapping_rules(ScanReportConcept.objects.get()), [])
        # ...and work again if it's switched back, when the uses are cleared
        self._put(body, map_to_concepts=True)
        switch(TableRole.STANDARD)
        body.refresh_from_db()
        self.assertFalse(body.map_to_concepts)
        self.assertTrue(save_mapping_rules(ScanReportConcept.objects.get()))

    def test_person_id_and_date_event_never_take_concepts(self):
        for body in (
            {"map_to_concepts": True},
            {"uses": [{"omop_field": "note_class_concept_id", "map_values": True}]},
        ):
            response = self._put(self.notes_person, **body)
            self.assertEqual(response.status_code, 400, response.content)
        # A column chosen as the Person ID later stops taking them too
        self._put(self.diagnosis, map_to_concepts=True)
        self.notes.person_id = self.diagnosis
        self.notes.save()
        self.assertEqual(self._add_concept(self.diagnosis).status_code, 400)

    def test_invalid_uses(self):
        values = {"omop_field": "note_class_concept_id", "map_values": True}
        cases = {
            "two concept uses": (
                self.note_type,
                [values, {"omop_field": "language_concept_id", "map_values": True}],
                {},
            ),
            "concept use and own records": (
                self.note_type,
                [values],
                {"map_to_concepts": True},
            ),
            "same field twice": (self.note_type, [values, values], {}),
            "text copied to a concept field": (
                self.note_type,
                [{"omop_field": "note_class_concept_id"}],
                {},
            ),
            "no omop field": (self.note_type, [{"map_values": True}], {}),
            "field of another role": (
                self.note_type,
                [{"omop_field": "lexical_variant"}],
                {},
            ),
            "own records on a note_nlp table": (
                self.negated,
                [],
                {"map_to_concepts": True},
            ),
        }
        for name, (column, uses, body) in cases.items():
            with self.subTest(name):
                response = self._put(column, uses, **body)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertTrue(response.json()["detail"])
        self.assertFalse(ScanReportTableFieldMapping.objects.exists())

        not_uses = self._put(self.note_type, ["note_text"])
        self.assertEqual(not_uses.status_code, 400)

    def test_only_concept_changes_wait_for_a_running_job(self):
        from jobs.models import Job, StageStatus

        Job.objects.create(
            scan_report_table=self.notes,
            status=StageStatus.objects.filter(value="IN_PROGRESS").first(),
        )
        self.assertEqual(
            self._put(self.notes_text, [{"omop_field": "note_text"}]).status_code, 200
        )
        response = self._put(self.notes_text, map_to_concepts=True)
        self.assertEqual(response.status_code, 400)
        self.assertIn("Auto-mapping is running", response.json()["detail"])
        # Nothing of the refused change is kept
        self.notes_text.refresh_from_db()
        self.assertFalse(self.notes_text.map_to_concepts)
        self.assertEqual(self.notes.field_mappings.count(), 1)

    def test_several_columns_can_fill_term_modifiers(self):
        subject = _field(self.nlp, "subject")
        use = [{"omop_field": "term_modifiers"}]
        self._put(self.negated, use)
        response = self._put(subject, use)
        self.assertEqual(response.status_code, 200, response.content)

        def columns():
            return sorted(
                self.nlp.field_mappings.filter(
                    omop_field__field="term_modifiers"
                ).values_list("source_field__name", flat=True)
            )

        self.assertEqual(columns(), ["negated", "subject"])
        self._put(subject, use)  # again: not doubled
        self.assertEqual(columns(), ["negated", "subject"])
        self._put(self.negated, [])
        self.assertEqual(columns(), ["subject"])

    def test_fixed_nlp_date(self):
        for value, status in (("2026-11-01", 200), ("01/11/2026", 400), ("x", 400)):
            with self.subTest(value):
                response = self._patch_fixed(
                    self.nlp, [{"omop_field": "nlp_datetime", "constant_value": value}]
                )
                self.assertEqual(response.status_code, status, response.content)
        self.assertEqual(
            self.nlp.field_mappings.get(
                omop_field__field="nlp_datetime"
            ).constant_value,
            "2026-11-01",
        )

    def test_fixed_values(self):
        self._put(self.notes_text, [{"omop_field": "note_text"}])
        response = self._patch_fixed(
            self.notes,
            [
                {"omop_field": "note_title", "constant_value": "Letter"},
                {
                    "omop_field": "note_class_concept_id",
                    "constant_value": str(self.class_concept.concept_id),
                },
            ],
        )
        self.assertEqual(response.status_code, 200, response.content)
        response = self._patch_fixed(
            self.notes, [{"omop_field": "note_title", "constant_value": None}]
        )
        self.assertEqual(
            self._uses(response), {"note_class_concept_id": None, "note_text": "text"}
        )
        # A column replaces a fixed value, but not the other way round
        self._put(
            self.note_type,
            [{"omop_field": "note_class_concept_id", "map_values": True}],
        )
        refused = self._patch_fixed(
            self.notes,
            [
                {
                    "omop_field": "note_class_concept_id",
                    "constant_value": str(self.class_concept.concept_id),
                }
            ],
        )
        self.assertEqual(refused.status_code, 400)
        self.assertIn("note_type", refused.json()["detail"])
        # Clearing a fixed value never clears a column
        response = self._patch_fixed(
            self.notes, [{"omop_field": "note_text", "constant_value": None}]
        )
        self.assertIn("note_text", self._uses(response))
        # The text of every note can't be the same fixed value
        refused = self._patch_fixed(
            self.notes, [{"omop_field": "note_text", "constant_value": "x"}]
        )
        self.assertEqual(refused.status_code, 400)

    def test_other_roles_have_no_uses_or_locks(self):
        for role in (TableRole.STANDARD, TableRole.DEATH):
            with self.subTest(role):
                table = ScanReportTable.objects.create(
                    scan_report=self.scan_report, name=role, table_role=role
                )
                column = _field(table, "code")
                table.person_id, table.date_event = column, _field(table, "d")
                table.save()
                self.assertEqual(
                    self._put(column, map_to_concepts=True).status_code, 400
                )
                # Every column takes concepts, even the Person ID's, as before
                for level in ("value", "field"):
                    self.assertEqual(
                        self._add_concept(column, level=level).status_code, 201
                    )

    def test_viewers_cannot_change_uses(self):
        viewer = get_user_model().objects.create(username="pippin", password="x")
        self.project.members.add(viewer)
        self.client.force_authenticate(viewer)
        response = self._put(self.notes_text, [{"omop_field": "note_text"}])
        self.assertEqual(response.status_code, 403)

    def test_field_edits_do_not_change_uses(self):
        response = self.client.patch(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/fields/{self.diagnosis.id}/",
            {"map_to_concepts": True, "description_column": "d"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.diagnosis.refresh_from_db()
        self.assertFalse(self.diagnosis.map_to_concepts)


class TestTableRoleChange(NoteTablesTestBase):
    """Changing a table's role, and that a refused change changes nothing."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.note_type = _field(cls.notes, "note_type")
        cls.notes.person_id = _field(cls.notes, "patient_id", "INT")
        cls.notes.date_event = _field(cls.notes, "note_date")
        cls.notes.save()
        cls.outpatient = ScanReportValue.objects.create(
            scan_report_field=cls.note_type, value="Outpatient", frequency=1
        )

    def setUp(self):
        super().setUp()
        # The note's class comes from the note_type column's values
        _use(self.notes, "note_id", self.notes_ref)
        _use(self.notes, "note_text", self.notes_text)
        _use(self.notes, "note_class_concept_id", self.note_type, map_values=True)
        save_mapping_rules(
            ScanReportConcept.objects.create(
                concept=self.class_concept,
                content_type=ContentType.objects.get_for_model(ScanReportValue),
                object_id=self.outpatient.id,
            )
        )
        self.url = f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/"

    def _rules(self):
        return MappingRule.objects.filter(source_field__scan_report_table=self.notes)

    @mock.patch("api.views.worker_service.trigger_auto_mapping")
    def test_role_change_clears_the_rules_made_for_the_old_role(self, mock_trigger):
        self.assertEqual(
            list(self._rules().values_list("omop_field__field", flat=True)),
            ["note_class_concept_id"],
        )
        response = self.client.patch(
            self.url, {"table_role": TableRole.STANDARD}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)

        # The note rule doesn't wait to be exported from a standard table:
        # auto-mapping, started by the update, rebuilds what the new role gives
        self.assertFalse(self._rules().exists())
        self.assertFalse(self.notes.field_mappings.exists())
        mock_trigger.assert_called_once()

    @mock.patch("api.views.worker_service.trigger_auto_mapping")
    def test_other_updates_leave_the_rules_to_auto_mapping(self, mock_trigger):
        response = self.client.patch(self.url, {"type_concept": None}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(self._rules().exists())
        self.assertTrue(self.notes.field_mappings.exists())
        mock_trigger.assert_called_once()

    @mock.patch("api.views.worker_service.trigger_auto_mapping")
    def test_update_refused_while_auto_mapping_runs_changes_nothing(self, mock_trigger):
        from jobs.models import Job, StageStatus

        Job.objects.create(
            scan_report_table=self.notes,
            status=StageStatus.objects.filter(value="IN_PROGRESS").first(),
        )
        response = self.client.patch(
            self.url, {"table_role": TableRole.STANDARD}, format="json"
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("job running", response.json()["detail"])

        self.notes.refresh_from_db()
        self.assertEqual(self.notes.table_role, TableRole.NOTE)
        self.assertEqual(self.notes.field_mappings.count(), 3)
        self.assertEqual(self._rules().count(), 1)
        mock_trigger.assert_not_called()


class TestValueMappingNeedsOneConceptPerValue(NoteTablesTestBase):
    """
    A column can only fill a concept field from its values once every concept on
    it would be used: none on the whole column, and one on each value. Otherwise
    the change is refused, saying what to remove first.
    """

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.note_type = _field(cls.notes, "note_type")
        cls.notes.person_id = _field(cls.notes, "patient_id", "INT")
        cls.notes.date_event = _field(cls.notes, "note_date")
        cls.notes.save()
        cls.letter = ScanReportValue.objects.create(
            scan_report_field=cls.note_type, value="Letter", frequency=1
        )
        cls.other_class = _concept(920004, "Clinic note", "Note Type")

    def _concept_on(self, target, concept):
        return ScanReportConcept.objects.create(
            concept=concept,
            content_type=ContentType.objects.get_for_model(type(target)),
            object_id=target.id,
        )

    def _fill_class_from(self, column):
        return self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/fields/{column.id}/uses/",
            {"uses": [{"omop_field": "note_class_concept_id", "map_values": True}]},
            format="json",
        )

    def test_refused_while_the_column_has_concepts_of_its_own(self):
        concept = self._concept_on(self.note_type, self.class_concept)
        response = self._fill_class_from(self.note_type)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(
            response.json()["detail"],
            "'note_type' has a concept mapped to the whole column. Each of its values "
            "takes its own concept to fill note_class_concept_id, so remove it from "
            "the column first.",
        )
        self.assertFalse(self.notes.field_mappings.exists())

        concept.delete()
        self.assertEqual(self._fill_class_from(self.note_type).status_code, 200)

    def test_refused_while_a_value_has_more_than_one_concept(self):
        self._concept_on(self.letter, self.class_concept)
        extra = self._concept_on(self.letter, self.other_class)
        response = self._fill_class_from(self.note_type)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(
            response.json()["detail"],
            "Each value of 'note_type' fills note_class_concept_id with one concept, "
            "but 'Letter' has more than one. Remove the extra concepts first.",
        )

        extra.delete()
        self.assertEqual(self._fill_class_from(self.note_type).status_code, 200)

    def test_the_whole_table_mapping_is_checked_too(self):
        self._concept_on(self.note_type, self.class_concept)
        response = self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.notes.id}/field-mappings/",
            [
                {"omop_field": "note_id", "source_field": self.notes_ref.id},
                {"omop_field": "note_text", "source_field": self.notes_text.id},
                {
                    "omop_field": "note_class_concept_id",
                    "source_field": self.note_type.id,
                    "map_values": True,
                },
            ],
            format="json",
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("whole column", response.json()["detail"])

    def test_a_term_column_keeps_several_concepts_per_value(self):
        # Each concept on a term gives a note_nlp record, as on any table
        term = ScanReportValue.objects.create(
            scan_report_field=self.nlp_code, value="22298006", frequency=1
        )
        self._concept_on(term, self.condition)
        self._concept_on(term, self.qualifier)
        self._concept_on(self.nlp_code, self.condition)
        response = self.client.put(
            f"/api/v2/scanreports/{self.scan_report.id}/tables/{self.nlp.id}/fields/{self.nlp_code.id}/uses/",
            {"uses": [{"omop_field": "note_nlp_concept_id", "map_values": True}]},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)


class TestLeftOutNoteTables(NoteTablesTestBase):
    def test_terms_not_yet_reviewed_are_named_as_the_reason(self):
        from services.table_field_mappings import left_out_note_tables

        _use(self.notes, "note_id", self.notes_ref)
        _use(self.notes, "note_text", self.notes_text)
        self.notes.person_id = _field(self.notes, "patient_id", "INT")
        self.notes.date_event = _field(self.notes, "note_date")
        self.notes.save()
        _add_vocabulary()
        _use(self.nlp, "note_id", self.nlp_note_ref)
        _use(self.nlp, "lexical_variant", self.nlp_term)
        _use(self.nlp, "nlp_datetime", self.nlp_processed)
        _use(self.nlp, "note_nlp_concept_id", self.nlp_code, vocabulary_id="SNOMED")

        self.assertEqual(
            left_out_note_tables(self.scan_report.id),
            "These note tables are left out of the rules until they're finished: "
            "nlp.csv (it isn't set which terms are about the patient).",
        )
        NlpLinkSettings.objects.create(scan_report_table=self.nlp, all_terms_apply=True)
        self.assertIsNone(left_out_note_tables(self.scan_report.id))
