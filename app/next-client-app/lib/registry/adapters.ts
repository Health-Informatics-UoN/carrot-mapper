/*
 * Turns registry API responses (types prefixed `Api`) into the view models
 * the registry components render.
 */
import type {
  ApiMapping,
  ApiMappingSetBrief,
  ApiMappingSetDetail,
  ApiMappingSetListItem,
  ApiMappingSetSeries,
  Mapping,
  MappingSet,
  MappingSetSeries,
  MappingSetSummary,
} from "@/types/mapping-registry";

const EMPTY = "—";

/** ISO timestamp → YYYY-MM-DD, or a dash for sets not yet published. */
const toDate = (value: string | null | undefined) =>
  value ? value.slice(0, 10) : EMPTY;

const OMOP_PREFIX = /^OMOP:/i;

export function toMapping(mapping: ApiMapping): Mapping {
  const set: ApiMappingSetBrief = mapping.mapping_set;
  const { subject, object } = mapping;
  return {
    id: String(mapping.id),
    mappingSetId: set.id,
    seriesId: set.series,
    sourceTerm: subject.label || subject.ext_source_value || subject.canonical_iri,
    subjectId: subject.canonical_iri,
    canonicalIri: subject.canonical_iri,
    targetConcept: object.label || object.canonical_iri,
    conceptId: object.canonical_iri.replace(OMOP_PREFIX, ""),
    vocabulary: object.prefix || set.object_source || EMPTY,
    vocabularyVersion:
      object.object_source_version || set.object_source_version || EMPTY,
    publisher: set.publisher ?? EMPTY,
    mappingSet: set.title,
    mappingSetVersion: set.set_version,
    predicate:
      mapping.predicate_modifier === "Not"
        ? `Not ${mapping.predicate}`
        : mapping.predicate,
    justification: mapping.mapping_justification,
    license: set.license ?? EMPTY,
    publishedAt: toDate(set.published_at),
  };
}

export function toMappingSet(
  set: ApiMappingSetListItem | ApiMappingSetDetail,
): MappingSet {
  return {
    id: set.id,
    seriesId: set.series,
    title: set.title,
    version: set.set_version,
    publisher: set.publisher ?? EMPTY,
    license: set.license ?? EMPTY,
    publishedAt: toDate(set.published_at),
    description: set.description,
    mappingCount: set.mapping_count,
    hasFile: "has_file" in set ? set.has_file : false,
  };
}

export function toMappingSetSummary(
  set: ApiMappingSetListItem,
): MappingSetSummary {
  return { ...toMappingSet(set), versionCount: set.version_count ?? 1 };
}

/**
 * A series with its versions, newest first. `series.versions` gives the
 * order (by version number); `versions` supplies each version's details.
 */
export function toSeries(
  series: ApiMappingSetSeries,
  versions: ApiMappingSetListItem[],
): MappingSetSeries {
  const byId = new Map(versions.map((version) => [version.id, version]));
  const ordered = series.versions
    .map((brief) => byId.get(brief.id))
    .filter((version): version is ApiMappingSetListItem => !!version)
    .map(toMappingSet);
  const latest = ordered[0];
  return {
    id: series.id,
    title: latest?.title ?? series.set_uri,
    publisher: latest?.publisher ?? EMPTY,
    description: latest?.description ?? "",
    versions: ordered,
  };
}

/** Id of a series' highest PUBLISHED version (drafts can sort above it). */
export function latestPublishedId(series: ApiMappingSetSeries | null) {
  return series?.versions.find((version) => version.status === "PUBLISHED")?.id;
}
