import django.db.models.deletion
from django.db import migrations, models

# Indexes that nothing uses, or that a composite index starting with the same
# column already covers. Each one slows down inserting scan report values,
# concepts and mapping rules.
#
# The foreign keys' own indexes are dropped with plain SQL: letting Django alter
# the fields would also drop and re-create the foreign key constraints, which
# re-validates (and locks) these large tables for no reason.
FK_INDEXES = [
    # (index, table, column, covered by)
    (
        "mapping_scanreportvalue_scan_report_field_id_50176ac7",
        "mapping_scanreportvalue",
        "scan_report_field_id",
        "idx_sr_value_field_value",
    ),
    (
        "mapping_mappingrule_scan_report_id_39e6c62d",
        "mapping_mappingrule",
        "scan_report_id",
        "idx_mappingrule_sr_concept",
    ),
    (
        "mapping_mappingrule_omop_field_id_067929a0",
        "mapping_mappingrule",
        "omop_field_id",
        "idx_maprule_omop_scr_fields",
    ),
]


class Migration(migrations.Migration):
    dependencies = [
        ("mapping", "0019_scanreport_uuid"),
    ]

    operations = [
        # Covered by idx_src_obj_content_concept (object_id, content_type, concept)
        migrations.RemoveIndex(
            model_name="scanreportconcept",
            name="idx_sr_concept_obj_content",
        ),
        # Values are only ever looked up within a field (idx_sr_value_field_value)
        migrations.AlterField(
            model_name="scanreportvalue",
            name="value",
            field=models.CharField(max_length=2048),
        ),
        migrations.AlterField(
            model_name="scanreportvalue",
            name="value_description",
            field=models.CharField(blank=True, max_length=512, null=True),
        ),
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunSQL(
                    sql=f'DROP INDEX IF EXISTS "{index}";',
                    reverse_sql=f'CREATE INDEX IF NOT EXISTS "{index}" ON "{table}" ("{column}");',
                )
                for index, table, column, _ in FK_INDEXES
            ],
            state_operations=[
                migrations.AlterField(
                    model_name="scanreportvalue",
                    name="scan_report_field",
                    field=models.ForeignKey(
                        db_index=False,
                        on_delete=django.db.models.deletion.CASCADE,
                        to="mapping.scanreportfield",
                    ),
                ),
                migrations.AlterField(
                    model_name="mappingrule",
                    name="scan_report",
                    field=models.ForeignKey(
                        db_index=False,
                        on_delete=django.db.models.deletion.CASCADE,
                        to="mapping.scanreport",
                    ),
                ),
                migrations.AlterField(
                    model_name="mappingrule",
                    name="omop_field",
                    field=models.ForeignKey(
                        db_index=False,
                        on_delete=django.db.models.deletion.CASCADE,
                        to="mapping.omopfield",
                    ),
                ),
            ],
        ),
    ]
