"""
- ScanReportTableFieldMapping.vocabulary_id: a note_nlp table's term column can
  hold codes of a vocabulary, looked up by Carrot Transform.
- ScanReportField.map_to_concepts: a note table's column whose concepts make
  records, as on a standard table.
- NlpLinkSettings.all_terms_apply: someone checked that no terms need excluding.
- Several columns can fill one note_nlp field (term_modifiers).
- Field mappings can no longer set note_event_id and note_event_field_concept_id
  (they need ids given in the CDM) or term_exists (it follows from the
  exclusions), so any that do are removed. They can't be put back on reversing.
"""

from django.db import migrations, models

REMOVED = {
    "note": ["note_event_id", "note_event_field_concept_id"],
    "note_nlp": ["term_exists"],
}


def remove_field_mappings(apps, schema_editor):
    FieldMapping = apps.get_model("mapping", "ScanReportTableFieldMapping")
    for table, fields in REMOVED.items():
        FieldMapping.objects.filter(
            omop_field__table__table=table, omop_field__field__in=fields
        ).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("mapping", "0024_nlp_tables"),
    ]

    operations = [
        migrations.AddField(
            model_name="scanreporttablefieldmapping",
            name="vocabulary_id",
            field=models.CharField(blank=True, max_length=20, null=True),
        ),
        migrations.AddField(
            model_name="scanreportfield",
            name="map_to_concepts",
            field=models.BooleanField(
                db_default=False,
                default=False,
                help_text="On a note table: concepts on this column make records, as on a standard table",
            ),
        ),
        migrations.AddField(
            model_name="nlplinksettings",
            name="all_terms_apply",
            field=models.BooleanField(
                db_default=False,
                default=False,
                help_text="Every term is about the patient, so none are excluded",
            ),
        ),
        migrations.RunPython(remove_field_mappings, migrations.RunPython.noop),
        migrations.RemoveConstraint(
            model_name="scanreporttablefieldmapping",
            name="sr_table_field_mapping_unique",
        ),
        migrations.AddConstraint(
            model_name="scanreporttablefieldmapping",
            constraint=models.UniqueConstraint(
                fields=("scan_report_table", "omop_field", "source_field"),
                name="sr_table_field_mapping_unique",
            ),
        ),
    ]
