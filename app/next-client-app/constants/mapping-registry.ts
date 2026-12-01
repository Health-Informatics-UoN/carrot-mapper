import type { CSSProperties } from "react";
import type { SearchFieldOption } from "../types/mapping-registry";

// Only fields the registry API can search or filter on; `value` is the API filter.
export const SEARCH_FIELDS: SearchFieldOption[] = [
  {
    value: "q",
    label: "Source term",
    examples: ["diabetes", "hypertension", "asthma", "chronic kidney disease"],
  },
  {
    value: "object_id",
    label: "OMOP concept ID",
    examples: ["201820", "8507", "316866"],
  },
  { value: "object_prefix", label: "Vocabulary", examples: ["OMOP"] },
  {
    value: "subject_id",
    label: "Canonical IRI",
    examples: ["carrot:gender/M"],
  },
  {
    value: "predicate",
    label: "Predicate",
    examples: ["skos:exactMatch", "skos:closeMatch"],
  },
  {
    value: "justification",
    label: "Justification",
    examples: ["semapv:ManualMappingCuration", "semapv:LexicalMatching"],
  },
];

export const SET_SEARCH_FIELDS: SearchFieldOption[] = [
  {
    value: "q",
    label: "Mapping set title",
    examples: ["Clinical terminology", "Diabetes mappings"],
  },
  { value: "license", label: "License", examples: ["CC-BY-4.0", "CC0-1.0"] },
];

/** The field searched when none is chosen. */
export const DEFAULT_SEARCH_FIELD = "q";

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
