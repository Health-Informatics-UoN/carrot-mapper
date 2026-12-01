import type { CSSProperties } from "react";
import type { SearchField, SearchFieldOption } from "../types/mapping-registry";

// Only fields the registry API can search or filter on.
export const SEARCH_FIELDS: SearchFieldOption[] = [
  { value: "sourceTerm", label: "Source term" },
  { value: "conceptId", label: "OMOP concept ID" },
  { value: "vocabulary", label: "Vocabulary" },
  { value: "canonicalIri", label: "Canonical IRI" },
  { value: "predicate", label: "Predicate" },
  { value: "justification", label: "Justification" },
];

export const SET_SEARCH_FIELDS: SearchFieldOption[] = [
  { value: "mappingSet", label: "Mapping set title" },
  { value: "license", label: "License" },
];

// Examples cycled through the search placeholder for each field.
export const SEARCH_EXAMPLES: Record<SearchField, string[]> = {
  sourceTerm: ["diabetes", "hypertension", "asthma", "chronic kidney disease"],
  conceptId: ["201820", "8507", "316866"],
  mappingSet: ["Clinical terminology", "Diabetes mappings"],
  vocabulary: ["OMOP"],
  canonicalIri: ["carrot:gender/M"],
  license: ["CC-BY-4.0", "CC0-1.0"],
  predicate: ["skos:exactMatch", "skos:closeMatch"],
  justification: ["semapv:ManualMappingCuration", "semapv:LexicalMatching"],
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
