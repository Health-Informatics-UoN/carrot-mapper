export type SearchField =
  | "sourceTerm"
  | "conceptId"
  | "mappingSet"
  | "vocabulary"
  | "canonicalIri"
  | "license"
  | "predicate"
  | "justification";

export type SearchFieldOption = { value: SearchField; label: string };

export type Mapping = {
  id: string;
  /** Id of the mapping set version this mapping was published in. */
  mappingSetId: string;
  /** Id of the mapping set (series) that version belongs to. */
  seriesId: string;
  sourceTerm: string;
  subjectId: string;
  canonicalIri: string;
  targetConcept: string;
  conceptId: string;
  vocabulary: string;
  vocabularyVersion: string;
  publisher: string;
  mappingSet: string;
  mappingSetVersion: string;
  predicate: string;
  justification: string;
  license: string;
  publishedAt: string;
};

/** One published version of a mapping set. */
export type MappingSet = {
  id: string;
  seriesId: string;
  title: string;
  version: string;
  publisher: string;
  license: string;
  publishedAt: string;
  description: string;
  /** How many mappings this version holds. */
  mappingCount: number;
  /** Whether an SSSOM file can be downloaded for this version. */
  hasFile: boolean;
};

/** A mapping set's row in the list: its latest version plus a version count. */
export type MappingSetSummary = MappingSet & { versionCount: number };

/** A mapping set and all of its published versions, newest first. */
export type MappingSetSeries = {
  id: string;
  title: string;
  publisher: string;
  description: string;
  versions: MappingSet[];
};

export type View = "mappings" | "sets";

export type Sort = { key: string; direction: "asc" | "desc" } | null;

export type RegistryStats = {
  totalMappings: number;
  totalSets: number;
};

/* ---- Registry API (Django `/api/v2/registry/`) response shapes ---- */

export type ApiTerm = {
  id: number;
  canonical_iri: string;
  label: string;
  kind: "SUBJECT" | "OBJECT";
  prefix: string;
  type: string;
  category: string;
  object_source_version: string;
  ext_term_level: "FIELD" | "VALUE" | "" | null;
  ext_source_field: string;
  ext_source_value: string;
};

export type ApiMappingSetBrief = {
  id: string;
  series: string;
  set_uri: string;
  set_version: string;
  title: string;
  status: string;
  license: string | null;
  publisher: string | null;
  object_source: string;
  object_source_version: string;
  published_at: string | null;
};

export type ApiMapping = {
  id: number;
  mapping_set: ApiMappingSetBrief;
  subject: ApiTerm;
  predicate: string;
  predicate_modifier: "" | "Not";
  object: ApiTerm;
  mapping_justification: string;
  mapping_cardinality: string;
  confidence: number | null;
  author_ids: string[];
  reviewer_ids: string[];
  mapping_date: string | null;
  comment: string;
};

export type ApiMappingSetListItem = {
  id: string;
  series: string;
  set_uri: string;
  set_version: string;
  title: string;
  description: string;
  status: string;
  origin: string;
  license: string | null;
  subject_source: string;
  subject_source_version: string;
  object_source: string;
  object_source_version: string;
  creator_ids: string[];
  publication_date: string | null;
  created_at: string;
  published_at: string | null;
  publisher: string | null;
  mapping_count: number;
  version_count?: number;
};

export type ApiMappingSetDetail = ApiMappingSetListItem & {
  subject_count: number;
  object_count: number;
  has_file: boolean;
};

export type ApiMappingSetSeries = {
  id: string;
  set_uri: string;
  source_scan_report: number | null;
  created_at: string;
  /** Versions the caller may see, highest version first. */
  versions: ApiMappingSetBrief[];
};

/** Query parameters accepted by the registry list endpoints. */
export type RegistryListParams = Record<string, string | number | boolean | undefined>;
