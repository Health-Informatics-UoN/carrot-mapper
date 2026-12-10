from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("mapping", "0026_scanreporttablefieldmapping_vocabulary_id"),
    ]

    operations = [
        migrations.AddField(
            model_name="scanreportfield",
            name="map_to_concepts",
            field=models.BooleanField(
                db_default=False,
                default=False,
                help_text="On a note table: concepts on this column make records, as on a standard table",
            ),
        ),
    ]
