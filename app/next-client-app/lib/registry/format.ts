/*
 * Display helpers for registry API data. Components render the API shapes
 * directly and use these for values that need formatting.
 */
import { format, isValid, parseISO } from "date-fns";
import type {
  Mapping,
  MappingSet,
  MappingSetSeries,
  Term,
} from "@/types/mapping-registry";

export const EMPTY = "—";

/** A value for display, or a dash when it's missing. */
export const orDash = (value: string | null | undefined) => value || EMPTY;

// Shown as e.g. "3 Dec 2026" and "3 Dec 2026 16:27", the activity log's style.
const DATE_FORMAT = "d MMM yyyy";
const DATE_TIME_FORMAT = "d MMM yyyy HH:mm";

const formatIso = (value: string | null | undefined, pattern: string) => {
  if (!value) return EMPTY;
  // parseISO reads a bare date ("2026-12-03") as local midnight, so it
  // never shifts to the previous day.
  const date = parseISO(value);
  return isValid(date) ? format(date, pattern) : value;
};

/** A date or timestamp as e.g. "3 Dec 2026", or a dash when missing. */
export const formatDate = (value: string | null | undefined) =>
  formatIso(value, DATE_FORMAT);

/** A timestamp as e.g. "3 Dec 2026 16:27", or a dash when missing. */
export const formatDateTime = (value: string | null | undefined) =>
  formatIso(value, DATE_TIME_FORMAT);

/** The most readable name a term has. */
export const termLabel = (term: Term) =>
  term.label || term.ext_source_value || term.canonical_iri;

/** OMOP concepts are stored as `OMOP:<concept_id>` CURIEs; show the bare id. */
export const conceptId = (term: Term) =>
  term.canonical_iri.replace(/^OMOP:/i, "");

/** The concept's page in Athena, for OMOP objects; null for other prefixes. */
export const athenaUrl = (term: Term) =>
  term.prefix.toUpperCase() === "OMOP"
    ? `https://athena.ohdsi.org/search-terms/terms/${encodeURIComponent(conceptId(term))}`
    : null;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

/**
 * The OMOP vocabulary of a mapping's object (e.g. "SNOMED"). Carrot records
 * it in the SSSOM `other` slot as `vocab:<vocabulary_id>`.
 */
export const omopVocabulary = (mapping: Mapping) =>
  mapping.other.match(/^vocab:(.+)$/i)?.[1] ?? "";

/** The vocabulary a mapping's target concept belongs to. */
export const vocabulary = (mapping: Mapping) =>
  orDash(
    omopVocabulary(mapping) ||
      mapping.object.prefix ||
      mapping.mapping_set.object_source,
  );

/**
 * A mapping's subject_source_version or object_source_version, else its set's
 * (for mappings imported before the import copied the set's onto each one).
 */
const sourceVersion = (
  mapping: Mapping,
  slot: "subject_source_version" | "object_source_version",
) => mapping[slot] || mapping.mapping_set[slot];

/** The version of the subject's vocabulary, e.g. ICD10 "2021 Release". */
export const subjectVocabularyVersion = (mapping: Mapping) =>
  sourceVersion(mapping, "subject_source_version");

/** The version of the object's vocabulary, e.g. OMOP "v5.0 01-OCT-26". */
export const objectVocabularyVersion = (mapping: Mapping) =>
  sourceVersion(mapping, "object_source_version");

/** e.g. "Exact match", or "Not exact match" for a negated mapping. */
export const predicateLabel = (mapping: Mapping) => {
  const label = mapping.predicate_label || mapping.predicate;
  return mapping.predicate_modifier === "Not"
    ? `Not ${label}`
    : capitalize(label);
};

/** e.g. "Lexical matching". */
export const justificationLabel = (mapping: Mapping) =>
  capitalize(
    mapping.mapping_justification_label || mapping.mapping_justification,
  );

/** A list slot (author_id, …) for display: labels where known, else ids. */
export const listOrDash = (ids: string[], labels: string[] = []) =>
  ids.length
    ? ids.map((id, i) => (labels[i] ? `${labels[i]} (${id})` : id)).join(", ")
    : EMPTY;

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

/**
 * The version that describes a series (title, description, publisher): its
 * latest published one, else its newest when none is published yet.
 */
export function describingVersion(
  series: MappingSetSeries,
  versions: MappingSet[],
): MappingSet | undefined {
  const latestId = latestPublishedId(series);
  return versions.find((version) => version.id === latestId) ?? versions[0];
}

/** Whether a version sorts below its series' highest PUBLISHED version. */
export function isOlderThanLatestPublished(
  series: MappingSetSeries | null,
  versionId: string,
) {
  const versions = series?.versions ?? [];
  const latest = versions.findIndex(
    (version) => version.status === "PUBLISHED",
  );
  const index = versions.findIndex((version) => version.id === versionId);
  return latest !== -1 && index > latest;
}
