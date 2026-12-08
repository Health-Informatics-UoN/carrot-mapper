import { MAX_FILE_SIZE_BYTES } from "./config";
import type { CSSProperties } from "react";
import type {
  SearchField,
  SearchFieldOption,
  View,
} from "../types/mapping-registry";
// Only fields the registry API can search or filter on; `value` is the API filter
// and `match` must mirror its lookup in app/api/registry/filters.py.
export const SEARCH_FIELDS: SearchFieldOption[] = [
  {
    value: "subject_label",
    label: "Subject label",
    match: "fuzzy",
    examples: ["diabetes", "hypertension", "asthma", "chronic kidney disease"],
  },
  {
    value: "object_label",
    label: "Object label",
    match: "fuzzy",
    examples: ["Type 2 diabetes mellitus", "Essential hypertension", "Asthma"],
  },
  {
    value: "subject_prefix",
    label: "Subject prefix",
    match: "exact",
    examples: ["carrot"],
  },
  {
    value: "object_prefix",
    label: "Object prefix",
    match: "exact",
    examples: ["OMOP"],
  },
  {
    value: "predicate",
    label: "Predicate",
    match: "exact",
    examples: ["skos:exactMatch", "skos:closeMatch"],
  },
  {
    value: "justification",
    label: "Justification",
    match: "exact",
    examples: ["semapv:ManualMappingCuration", "semapv:LexicalMatching"],
  },
];

export const SET_SEARCH_FIELDS: SearchFieldOption[] = [
  {
    value: "q",
    label: "Set Title",
    match: "fuzzy",
    examples: ["Clinical terminology", "Diabetes mappings"],
  },
  {
    value: "license",
    label: "Set License",
    match: "exact",
    examples: ["CC0-1.0", "PDDL-1.0"],
  },
];

export const SEARCH_FIELDS_BY_VIEW: Record<View, SearchFieldOption[]> = {
  mappings: SEARCH_FIELDS,
  sets: SET_SEARCH_FIELDS,
};

// The landing page searches either view; the chosen field decides which.
// Field values must stay unique across both lists.
export const LANDING_SEARCH_FIELDS: SearchFieldOption[] = [
  ...SEARCH_FIELDS,
  ...SET_SEARCH_FIELDS,
];

/** The field searched in each view when none is chosen. */
export const DEFAULT_SEARCH_FIELD: Record<View, SearchField> = {
  mappings: "subject_label",
  sets: "q",
};

export const PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50];
export const DEFAULT_PAGE_SIZE = 10;
export const SEARCH_DEBOUNCE_MS = 350;

export const RESULTS_URL_KEYS = {
  mappings: "registry:lastMappingsUrl",
  mappingSets: "registry:lastMappingSetsUrl",
} as const;

// Keeps the dialogs fading/zooming in place instead of sliding in from the top-left.
export const STATIC_DIALOG_STYLE = {
  "--tw-enter-translate-x": "0px",
  "--tw-enter-translate-y": "0px",
  "--tw-exit-translate-x": "0px",
  "--tw-exit-translate-y": "0px",
} as CSSProperties;

// Version of the Registry Terms shown at /registry/terms. Keep in sync with
// REGISTRY_TERMS_VERSION in app/api/registry/models.py, which records the
// version each publisher accepted; bump both whenever the terms change.
export const REGISTRY_TERMS_VERSION = "2026-12-interim";
export const REGISTRY_TERMS_PATH = "/registry/terms";

// Plain-English summary of each licence on the registry's open-licence
// allowlist (seeded in app/api/registry/migrations/
// 0010_open_licenses_and_terms_acceptance.py), keyed by SPDX id. Also sets the
// order of the publish dialog's licence select. The first launch allows the
// public-domain dedications only; add licences here when the allowlist grows.
export const LICENSE_SUMMARIES: Record<string, string> = {
  "CC0-1.0": "No conditions — public domain",
  "PDDL-1.0": "No conditions — public domain (database licence)",
};

export const DEFAULT_PUBLISH_LICENSE = "CC0-1.0";

// SSSOM files accepted for upload to the Registry, and the multipart form
// field the file is sent in. Keep in sync with the Django SSSOM upload view.
export const SSSOM_UPLOAD_ACCEPT = ".sssom.tsv,text/tab-separated-values";
export const SSSOM_UPLOAD_EXTENSIONS = [".sssom.tsv", ".tsv"];
export const SSSOM_UPLOAD_FILE_FIELD = "file";
// Largest SSSOM file the upload form accepts: 1 MB under the request limit
// (MAX_FILE_SIZE_BYTES, Next's server action body limit, which matches the
// API's REGISTRY_UPLOAD_MAX_BYTES), leaving room for the rest of the form.
export const SSSOM_UPLOAD_MAX_BYTES = MAX_FILE_SIZE_BYTES - 1024 * 1024;
export const IN_FLIGHT_STATUS_POLL_INTERVAL_MS = 5_000;
export const IMPORTS_URL = "v2/registry/imports/";
export const IMPORT_VALIDATE_URL = `${IMPORTS_URL}validate/`;
