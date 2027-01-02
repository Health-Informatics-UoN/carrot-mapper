from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("mapping", "0025_nlp_column_uses_and_terms"),
    ]

    operations = [
        migrations.CreateModel(
            name="DataDictionaryEntry",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("row_number", models.PositiveIntegerField()),
                ("table_name", models.CharField(max_length=256)),
                ("field_name", models.CharField(max_length=2048)),
                ("code", models.TextField(blank=True, default="")),
                ("value", models.TextField(blank=True, default="")),
                ("domain", models.TextField(blank=True, default="")),
                (
                    "data_dictionary",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="entries",
                        to="mapping.datadictionary",
                    ),
                ),
            ],
            options={
                "ordering": ("row_number", "id"),
            },
        ),
        migrations.AddConstraint(
            model_name="datadictionaryentry",
            constraint=models.UniqueConstraint(
                fields=("data_dictionary", "row_number"),
                name="dd_entry_row_unique",
            ),
        ),
        migrations.AddIndex(
            model_name="datadictionaryentry",
            index=models.Index(
                fields=["data_dictionary", "table_name"],
                name="idx_ddentry_dict_table",
            ),
        ),
    ]
