/*
 * Display helpers for registry API data. Components render the API shapes
 * directly and use these for values that need formatting.
 */
import type {
  Mapping,
  MappingSet,
  MappingSetSeries,
  Term,
} from "@/types/mapping-registry";

export const EMPTY = "—";

/** A value for display, or a dash when it's missing. */
export const orDash = (value: string | null | undefined) => value || EMPTY;

/** ISO timestamp → YYYY-MM-DD, or a dash for sets not yet published. */
export const formatDate = (value: string | null | undefined) =>
  value ? value.slice(0, 10) : EMPTY;

/** The most readable name a term has. */
export const termLabel = (term: Term) =>
  term.label || term.ext_source_value || term.canonical_iri;

/** OMOP concepts are stored as `OMOP:<concept_id>` CURIEs; show the bare id. */
export const conceptId = (term: Term) =>
  term.canonical_iri.replace(/^OMOP:/i, "");

/** The vocabulary a mapping's target concept belongs to. */
export const vocabulary = (mapping: Mapping) =>
  orDash(mapping.object.prefix || mapping.mapping_set.object_source);

export const vocabularyVersion = (mapping: Mapping) =>
  orDash(
    mapping.object.object_source_version ||
      mapping.mapping_set.object_source_version,
  );

export const predicateLabel = (mapping: Mapping) =>
  mapping.predicate_modifier === "Not"
    ? `Not ${mapping.predicate}`
    : mapping.predicate;

/**
 * A series' versions with full details, newest first. `series.versions`
 * gives the order (by version number); `versions` supplies the details.
 */
export function orderVersions(
  series: MappingSetSeries,
  versions: MappingSet[],
): MappingSet[] {
  const byId = new Map(versions.map((version) => [version.id, version]));
  return series.versions
    .map((brief) => byId.get(brief.id))
    .filter((version): version is MappingSet => !!version);
}

/** Id of a series' highest PUBLISHED version (drafts can sort above it). */
export function latestPublishedId(series: MappingSetSeries | null) {
  return series?.versions.find((version) => version.status === "PUBLISHED")?.id;
}
