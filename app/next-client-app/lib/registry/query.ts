/*
 * Maps the registry UI's URL state (search field, sort key) onto the
 * registry API's query parameters.
 */
import type {
  RegistryListParams,
  SearchField,
  View,
} from "@/types/mapping-registry";

/** UI sort key → API `ordering` field, for tables of mappings. */
export const MAPPING_ORDERING: Record<string, string> = {
  sourceTerm: "subject__label",
  canonicalIri: "subject__canonical_iri",
  targetConcept: "object__label",
  conceptId: "object__canonical_iri",
  vocabulary: "object__prefix",
  publisher: "mapping_set__publisher__username",
  mappingSet: "mapping_set__title",
  mappingSetVersion: "mapping_set__set_version",
  license: "mapping_set__license_id",
  predicate: "predicate_id",
  justification: "mapping_justification_id",
  publishedAt: "mapping_set__published_at",
};

/** UI sort key → API `ordering` field, for the mapping set list. */
export const MAPPING_SET_ORDERING: Record<string, string> = {
  title: "title",
  publisher: "publisher__username",
  version: "set_version",
  license: "license_id",
  publishedAt: "published_at",
  versionCount: "version_count",
};

/**
 * `ordering` URL value (`key` or `-key`, UI keys) → API ordering, or
 * undefined when the key isn't sortable.
 */
export function toApiOrdering(
  ordering: string | null | undefined,
  view: View,
): string | undefined {
  if (!ordering) return undefined;
  const desc = ordering.startsWith("-");
  const key = desc ? ordering.slice(1) : ordering;
  const field = (view === "mappings" ? MAPPING_ORDERING : MAPPING_SET_ORDERING)[
    key
  ];
  return field ? `${desc ? "-" : ""}${field}` : undefined;
}

/** The API filter for a search in the given field. */
export function toApiSearch(
  field: SearchField,
  query: string,
  view: View,
): RegistryListParams {
  const value = query.trim();
  if (!value) return {};
  if (view === "sets") {
    return field === "license" ? { license: value } : { q: value };
  }
  switch (field) {
    case "conceptId":
      // OMOP concepts are stored as `OMOP:<concept_id>` CURIEs.
      return { object_id: value.includes(":") ? value : `OMOP:${value}` };
    case "canonicalIri":
      return { subject_id: value };
    case "vocabulary":
      return { object_prefix: value };
    case "predicate":
      return { predicate: value };
    case "justification":
      return { justification: value };
    default:
      return { q: value };
  }
}
