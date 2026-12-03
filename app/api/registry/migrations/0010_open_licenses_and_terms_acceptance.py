"""
Interim licensing model (discussion #44).

1. Record which Registry Terms a publisher accepted on each ImportJob.
2. Seed the registry's licence allowlist: the Open Definition "recommended
conformant" licences (https://opendefinition.org/licenses/).

The registry hosts public, open-licensed mapping sets only, so this short
curated list replaces the full SPDX License List that the Airflow
``license_sync`` DAG used to load. Ids are SPDX ids, the same keys the DAG
used, so existing rows keep their primary key.

Licences not on the list are deleted, or deprecated when a mapping set still
references them (the FK is PROTECT).
"""

from django.db import migrations, models

SPDX_LICENSE_IRI = "https://spdx.org/licenses/"

# (SPDX id, SPDX name, other IRIs the licence is known by)
# see_also feeds the Airflow match_license, which resolves the licence IRI in
# an uploaded SSSOM file. It already ignores scheme, "www.", a trailing slash
# and page suffixes such as /legalcode, so one form of each IRI is enough;
# both the deed and the legal code are listed so the common forms match exactly.
OPEN_LICENSES = [
    (
        "CC0-1.0",
        "Creative Commons Zero v1.0 Universal",
        [
            "https://creativecommons.org/publicdomain/zero/1.0/",
            "https://creativecommons.org/publicdomain/zero/1.0/legalcode",
        ],
    ),
    (
        "PDDL-1.0",
        "Open Data Commons Public Domain Dedication & License 1.0",
        [
            "https://opendatacommons.org/licenses/pddl/1.0/",
            "https://opendatacommons.org/licenses/pddl/1-0/",
        ],
    ),
    (
        "CC-BY-4.0",
        "Creative Commons Attribution 4.0 International",
        [
            "https://creativecommons.org/licenses/by/4.0/",
            "https://creativecommons.org/licenses/by/4.0/legalcode",
        ],
    ),
    (
        "ODC-By-1.0",
        "Open Data Commons Attribution License v1.0",
        [
            "https://opendatacommons.org/licenses/by/1.0/",
            "https://opendatacommons.org/licenses/by/1-0/",
        ],
    ),
    (
        "CC-BY-SA-4.0",
        "Creative Commons Attribution Share Alike 4.0 International",
        [
            "https://creativecommons.org/licenses/by-sa/4.0/",
            "https://creativecommons.org/licenses/by-sa/4.0/legalcode",
        ],
    ),
    (
        "ODbL-1.0",
        "Open Data Commons Open Database License v1.0",
        [
            "https://opendatacommons.org/licenses/odbl/1.0/",
            "https://opendatacommons.org/licenses/odbl/1-0/",
        ],
    ),
]

OPEN_LICENSE_IDS = [lic[0] for lic in OPEN_LICENSES]


def seed_open_licenses(apps, schema_editor):
    License = apps.get_model("registry", "License")
    MappingSet = apps.get_model("registry", "MappingSet")

    # Clear out the rest first, so no leftover row holds an IRI (unique) that
    # an allowlisted licence is about to take.
    others = License.objects.exclude(id__in=OPEN_LICENSE_IDS)
    # license_id is nullable; a NULL in a NOT IN subquery would match nothing.
    referenced = MappingSet.objects.filter(license_id__isnull=False).values(
        "license_id"
    )
    others.exclude(id__in=referenced).delete()
    others.update(is_deprecated=True)

    for id_, label, see_also in OPEN_LICENSES:
        License.objects.update_or_create(
            id=id_,
            defaults={
                "license_iri": f"{SPDX_LICENSE_IRI}{id_}",
                "spdx_id": id_,
                "label": label,
                "is_open": True,
                "is_deprecated": False,
                "see_also": see_also,
            },
        )


class Migration(migrations.Migration):
    dependencies = [
        ("registry", "0009_mappingset_withdrawal"),
    ]

    operations = [
        migrations.AddField(
            model_name="importjob",
            name="terms_version",
            field=models.CharField(blank=True, default="", max_length=32),
        ),
        migrations.AddField(
            model_name="importjob",
            name="terms_accepted_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(seed_open_licenses, migrations.RunPython.noop),
    ]
