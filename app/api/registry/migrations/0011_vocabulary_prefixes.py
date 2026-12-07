from django.db import migrations, models

# The prefixes of the subjects of Carrot's vocabulary ("V") mappings
# (<prefix>:<concept_code>, e.g. ICD10:Z99.1), reserved by the registry_import
# DAG. A copy of the Airflow rules exporter's VOCABULARY_PREFIXES
# (app/airflow/dags/libs/rules_export/sssom.py): keep them in sync.
VOCABULARY_FALLBACK_IRI = "https://carrot.ac.uk/registry/vocabularies/"
VOCABULARY_PREFIXES = {
    "SNOMED": "http://snomed.info/id/",
    "ICD10": "https://icd.who.int/browse10/2019/en#/",
    "ICD10CM": "https://www.icd10data.com/search?s=",
    "ICD9CM": "http://icd9cm.chrisendres.com/index.php?action=search&srchtext=",
    "LOINC": "https://loinc.org/",
    "RxNorm": "https://mor.nlm.nih.gov/RxNav/search?searchBy=RXCUI&searchTerm=",
    "ATC": "http://www.whocc.no/atc_ddd_index/?code=",
    "MeSH": "http://id.nlm.nih.gov/mesh/",
    "HCPCS": "http://purl.bioontology.org/ontology/HCPCS/",
    "CPT4": "https://www.aapc.com/codes/cpt-codes/",
    "NDC": "http://www.hipaaspace.com/Medical_Billing/Coding/National.Drug.Codes/",
    "Read": f"{VOCABULARY_FALLBACK_IRI}Read/",
    "OPCS4": f"{VOCABULARY_FALLBACK_IRI}OPCS4/",
    "ICDO3": f"{VOCABULARY_FALLBACK_IRI}ICDO3/",
    "dmd": f"{VOCABULARY_FALLBACK_IRI}dm%2Bd/",
}


def seed_vocabulary_prefixes(apps, schema_editor):
    """
    A name or namespace already registered (by an earlier SSSOM upload) is
    skipped: its terms keep their prefix, and the DAG rewrites CURIEs in a
    registered namespace to the registered name.
    """
    Prefix = apps.get_model("registry", "Prefix")
    names = set(Prefix.objects.values_list("prefix", flat=True))
    namespaces = set(Prefix.objects.values_list("namespace", flat=True))
    Prefix.objects.bulk_create(
        [
            Prefix(prefix=name, namespace=namespace)
            for name, namespace in VOCABULARY_PREFIXES.items()
            if name not in names and namespace not in namespaces
        ],
        ignore_conflicts=True,
    )


class Migration(migrations.Migration):
    dependencies = [
        ("registry", "0010_open_licenses_and_terms_acceptance"),
    ]

    operations = [
        migrations.RunPython(seed_vocabulary_prefixes, migrations.RunPython.noop),
        migrations.RemoveField(model_name="term", name="object_source_version"),
        migrations.RemoveField(model_name="term", name="subject_source_version"),
        migrations.AddField(
            model_name="mapping",
            name="subject_source_version",
            field=models.CharField(
                blank=True, db_default="", default="", max_length=255
            ),
        ),
        migrations.AddField(
            model_name="mapping",
            name="object_source_version",
            field=models.CharField(
                blank=True, db_default="", default="", max_length=255
            ),
        ),
    ]
