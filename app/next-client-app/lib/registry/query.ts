/*
 * Turns the registry UI's URL state into registry API query parameters.
 * Search fields and sort keys are the API's own names, so this only guards
 * against values the API doesn't support.
 */
import type {
  RegistryListParams,
  SearchField,
  View,
} from "@/types/mapping-registry";

/** API `ordering` fields the mapping tables can sort by. */
const MAPPING_ORDERING = new Set([
  "subject__label",
  "subject__canonical_iri",
  "object__label",
  "object__canonical_iri",
  "object__prefix",
  "mapping_set__publisher__username",
  "mapping_set__title",
  "mapping_set__set_version",
  "mapping_set__license_id",
  "predicate_id",
  "mapping_justification_id",
  "mapping_set__published_at",
]);

/** API `ordering` fields the mapping set list can sort by. */
const MAPPING_SET_ORDERING = new Set([
  "title",
  "publisher__username",
  "set_version",
  "license_id",
  "published_at",
  "version_count",
]);

/** `ordering` URL value (`field` or `-field`), or undefined when not sortable. */
export function toApiOrdering(
  ordering: string | null | undefined,
  view: View,
): string | undefined {
  if (!ordering) return undefined;
  const field = ordering.replace(/^-/, "");
  const allowed = view === "mappings" ? MAPPING_ORDERING : MAPPING_SET_ORDERING;
  return allowed.has(field) ? ordering : undefined;
}

/** The API filter for a search in the given field. */
export function toApiSearch(
  field: SearchField,
  query: string,
): RegistryListParams {
  const value = query.trim();
  if (!value) return {};
  // OMOP concepts are stored as `OMOP:<concept_id>` CURIEs.
  if (field === "object_id" && !value.includes(":")) {
    return { object_id: `OMOP:${value}` };
  }
  return { [field]: value };
}
