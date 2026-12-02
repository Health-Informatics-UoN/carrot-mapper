# Interim licensing model: seeded open-licence allowlist, clearer publish dialog, CMR Terms page

## Context

Discussion [#44](https://github.com/orgs/Health-Informatics-UoN/discussions/44) agreed on the following:

- The registry hosts **public, open-licensed** sets only. There is no private or "visible but not reusable" mode.
- The licence list is a short curated set: the Open Definition "recommended conformant" licences.
- Reusers are responsible for complying with a licence; the CMR does not enforce it.
- The interim terms follow GitHub's ToS:
  - Publishers keep ownership.
  - Publishers grant the CMR a licence to host and display.
  - Publishers warrant they have the right to share, including restricted vocabularies.
  - There is a takedown process.
  - Liability is disclaimed.
- Formal terms are pending review by the UoN legal team.

Today, by contrast:

- Licences come from the full SPDX list (about 700 entries), loaded by the monthly Airflow `license_sync` DAG. On a fresh database the table stays empty until that DAG runs, so publishing breaks.
- The publish dialog (scan report → "Publish to Registry") never tells users what publishing means.
- There is no terms page.

Goals:

1. Seed the allowlist in a Django migration and remove the DAG.
2. Make the publish dialog explain the consequences of publishing and require the publisher to accept the terms. The backend enforces and records that acceptance.
3. Add a short public page at `/registry/terms` holding the interim CMR Terms.

---

# Phase 1 — Seed licence allowlist, remove `license_sync` DAG (backend only)

_Standalone PR. Unblocks fresh environments. Verify: steps 1, 2, 6 below._

## 1. Backend: seed licences, drop the DAG

**Migration `app/api/registry/migrations/0009_seed_open_licenses.py`**

- Follow the `update_or_create` pattern in `0002_seed_reference_data.py`.
- Seed these 6 licences. The ids are the SPDX ids that already exist in the old list, so existing rows keep their key:
  - `CC0-1.0`
  - `PDDL-1.0`
  - `CC-BY-4.0`
  - `ODC-By-1.0`
  - `CC-BY-SA-4.0`
  - `ODbL-1.0`
- Field values:
  - `license_iri` = `https://spdx.org/licenses/<id>`, matching what the DAG stored.
  - `spdx_id` = `id`; `label` = the SPDX name.
  - `is_open=True`, `is_deprecated=False`.
  - `see_also` = the creativecommons.org / opendatacommons.org URLs. Include both the plain and `/legalcode` forms, and http/https where SSSOM files use them; check what `airflow/test/test_registry_import_db.py:57` expects. `match_license` uses `see_also` to resolve an uploaded file's licence.
- Clean up the other rows:
  - Delete every row not on the allowlist that no `MappingSet` references.
  - Set `is_deprecated=True` on any that are still referenced, because the FK is PROTECT. You confirmed no real sets exist, so this only guards against stray test data.
- Reverse migration: `noop`.

**Other backend changes**

- `registry/models.py:36-58`: rewrite the `License` docstring to "seeded by migration 0009; curated Open Definition allowlist" and remove the DAG wording.
- `registry/serializers.py:49`: restrict the publish `license` queryset to `License.objects.filter(is_deprecated=False)`.
- `registry/views.py:428`: make `LicenseListView` public with `PublicReadMixin`, like the other read views, so public pages can use it later.
- Delete the DAG:
  - Remove `airflow/dags/license_sync_dag.py` and `airflow/dags/libs/license_sync/`.
  - Remove `SPDX_LICENSE_LIST_URL` from `airflow/dags/libs/settings.py:25-27`.
  - Fix the comments that mention `license_sync` in `airflow/dags/libs/registry_import/queries.py:65` and `airflow/test/test_registry_import_db.py:57,192,1241`.

---

# Phase 2 — Terms of Service: `/registry/terms` page + backend acceptance record

_Do §5 (page) first, then §2 (backend), so the checkbox in Phase 3 has something to link to. Verify: steps 2, 4._

## 5. Frontend: `/registry/terms` page

Route: `app/(public)/registry/terms/page.tsx`

- `registry/` is already excluded from auth in `proxy.ts:18`, so no matcher change is needed.
- Static TSX with Tailwind headings and lists. There is no MDX or `prose` plugin, and none is added.
- Constant `REGISTRY_TERMS_VERSION`; keep it in sync with the backend value.

Content:

- A notice at the top: "Interim terms, pending review by the University of Nottingham legal team. Version 2026-12-interim."
- Short sections:
  1. **Your content.** You keep ownership.
  2. **Licence to the Registry.** You grant UoN/CMR a worldwide, royalty-free licence to host, store, reproduce, display, index, convert between SSSOM formats and distribute the content, so the service can run.
  3. **Licence to other users.** Published versions are available under the open licence you selected. Only open licences from the allowlist are accepted, and private sets are not supported.
  4. **Your responsibilities as publisher.** You have the right to share the content, including terms from restricted vocabularies such as CPT4 or licensed SNOMED CT content. It contains no personal or identifiable data.
  5. **Responsibilities of reusers.** Reusers must follow the licence, including attribution and share-alike. The Registry does not enforce licences.
  6. **Permanence and withdrawal.** Published versions are immutable. A version may be withdrawn from listings, but copies already downloaded remain under their original licence.
  7. **Takedown and contact.** How to report content that infringes rights. Use a placeholder contact for now, to be confirmed.
  8. **Disclaimer and limitation of liability.** Provided "as is"; mappings are not clinically validated; no liability for use.
  9. **Changes to these terms.**

Links to the page:

- From the publish checkbox.
- From the registry pages (e.g. a small "Terms" link on the registry landing/search page).
- From `components/core/footer.tsx:22-38`, as a `next/link` named "Registry Terms", shown only when `enableMappingsRegistryFeatures` is on.

## 2. Backend: enforce and record terms acceptance

- New constant `REGISTRY_TERMS_VERSION = "2026-12-interim"` in `registry/constants.py`, or wherever the registry already keeps constants.
- New fields on `ImportJob` (`models.py:140`), with a migration:
  - `terms_version = CharField(max_length=32, blank=True, default="")`
  - `terms_accepted_at = DateTimeField(null=True, blank=True)`
- `ScanReportRegistryPublishSerializer`:
  - Add `accept_terms = serializers.BooleanField()`.
  - Add `validate_accept_terms`, which raises unless the value is `True`. The error message names the terms page.
- `services.submit_direct_publish`, at its single `ImportJob.objects.create` call (`services.py:228`): set `terms_version=REGISTRY_TERMS_VERSION` and `terms_accepted_at=timezone.now()`.
- Keep this out of `overrides`: the DAG ignores unknown keys but warns about them (`normalise_overrides`).

---

# Phase 3 — Publish dialog + licence picker (frontend)

_Depends on Phases 1–2. Verify: steps 3, 5._

## 3. Frontend: licence picker

File: `components/scanreports/registry/RegistryLicenseField.tsx`

- With 6 options, the search combobox, the "Open licences only" checkbox, `RECOMMENDED_LICENSE_IDS` and the 100-item limit are no longer needed. Replace them with a plain choice list: radio-style cards, or the existing Select if there is one in `components/ui`.
- Each option shows:
  - the label and SPDX id;
  - a one-line plain-English summary, from a small map `LICENSE_SUMMARIES` in `constants/mapping-registry.ts`. For example:
    - CC0: "No conditions — public domain"
    - CC-BY: "Reusers must credit you"
    - CC-BY-SA / ODbL: "Credit + share derivatives under the same licence"
  - a "Read licence ↗" link to `license_iri`.
- `CC-BY-4.0` is the default in the form's initial values in `PublishToRegistryForm.tsx`.

Public registry views:

- In `mapping-set-version-details.tsx:70` and `mapping-details.tsx:247`, turn the licence id into a link to `https://spdx.org/licenses/<id>`.
- Add a small helper in `lib/registry/format.ts`.

## 4. Frontend: publish dialog

Files: `components/scanreports/registry/PublishToRegistryForm.tsx` and `PublishToRegistryDialog.tsx`

**New component `components/scanreports/registry/PublishConsequences.tsx`**

- An `Alert` (`components/ui/alert.tsx`) headed "What publishing means", shown above the footer. The bullets read:
  - **Public and permanent:** "Version X.Y.Z becomes visible to anyone, without login, on the Carrot Mappings Registry. Anyone can search it and download it in SSSOM format."
  - **Immutable:** "A published version and its licence can't be edited or made private. To change something, publish a new version. Copies that have already been downloaded stay under this licence."
  - **Reuse:** "Others may reuse and adapt your mappings under the licence you choose. The licence sets their obligations (e.g. attribution). The Registry does not enforce licences."
  - **No warranty:** "The Registry hosts the mappings as provided. It does not validate them and accepts no liability for their accuracy or how they are used."
  - **Async:** "Publishing runs in the background. You'll get a notification when it finishes or fails."
- Pass in the version number shown in the trigger and `RegistryVersionField`, so the text names the exact version.

**Required terms checkbox**

- Add `acceptTerms: false` to `FormValues` and `Yup.boolean().oneOf([true], "You must accept the Registry Terms")` to `buildValidationSchema`.
- Render it after `RegistryOrcidFields`, using the Checkbox + Label pattern in `RegistryOrcidFields.tsx:30-42`. The label reads: "I confirm I have the right to share these mappings under the selected licence, including any content from licensed vocabularies (e.g. CPT4, SNOMED CT), and I agree to the [Registry Terms ↗](/registry/terms)."
- The link opens in a new tab so form state isn't lost.

**Other changes**

- `api/registry.ts`: add `accept_terms: boolean` to `PublishToRegistryPayload` and send it.
- Rename the Publish button to "Publish publicly".
- `DialogContent` needs a `max-h` and scroll, because the dialog is longer now.

---

## 6. Tests (spread across phases)

- Phase 1: migration test + Airflow `match_license` test.
- Phase 2: publish API `accept_terms` tests.

Details:

- `api/test/test_registry_publish.py`:
  - Publishing without `accept_terms`, or with `false`, returns 400.
  - With `true`, the job stores `terms_version` and `terms_accepted_at`.
  - A deprecated licence id is rejected.
  - Update the existing tests to send `accept_terms: true`.
- Migration test:
  - After migrating, exactly the 6 allowlisted licences exist with `is_deprecated=False`.
  - Re-running is idempotent.
- Airflow `test_registry_import_db.py`: still passes; `match_license` resolves the CC-BY-4.0 IRI through `see_also`.

## Verification

1. `docker compose up`, then check that `migrate` runs cleanly on both a fresh database and one that already has the SPDX rows. Afterwards `License.objects.count() == 6`.
2. Run the API tests (`pytest api/test/test_registry_publish.py api/test/test_registry*`) and the Airflow tests for registry import.
3. In the UI, open a scan report → Publish to Registry and check that:
   - the dialog shows 6 licences with summaries and links;
   - "What publishing means" shows the correct next version;
   - Publish is blocked until the box is ticked;
   - the job then succeeds, and the published set's licence links to SPDX.
4. While logged out, `/registry/terms` loads, and the footer and dialog links reach it.
5. `npx tsc --noEmit` and `npm run lint` in `next-client-app`.
6. The Airflow UI no longer lists `license_sync`.
