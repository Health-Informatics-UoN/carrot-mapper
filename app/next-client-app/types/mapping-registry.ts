/** Registry API filter a search box value is sent as. */
export type SearchField =
  | "q"
  | "object_id"
  | "subject_id"
  | "object_prefix"
  | "predicate"
  | "justification"
  | "license";

export type SearchFieldOption = {
  value: SearchField;
  label: string;
  /** Cycled through the search box placeholder. */
  examples: string[];
};

export type View = "mappings" | "sets";

export type Sort = { key: string; direction: "asc" | "desc" } | null;

export type RegistryStats = {
  totalMappings: number;
  totalSets: number;
};

/* ---- Registry API (Django `/api/v2/registry/`) response shapes ---- */
/* These mirror the serializers in app/api/registry/serializers.py. */

export type Term = {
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

export type MappingSetBrief = {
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

export type Mapping = {
  id: number;
  mapping_set: MappingSetBrief;
  subject: Term;
  predicate: string;
  predicate_modifier: "" | "Not";
  object: Term;
  mapping_justification: string;
  mapping_cardinality: string;
  confidence: number | null;
  author_ids: string[];
  reviewer_ids: string[];
  mapping_date: string | null;
  comment: string;
};

export type MappingSet = {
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

export type MappingSetDetail = MappingSet & {
  subject_count: number;
  object_count: number;
  has_file: boolean;
};

export type MappingSetSeries = {
  id: string;
  set_uri: string;
  source_scan_report: number | null;
  created_at: string;
  /** Versions the caller may see, highest version first. */
  versions: MappingSetBrief[];
};

/** Query parameters accepted by the registry list endpoints. */
export type RegistryListParams = Record<
  string,
  string | number | boolean | undefined
>;
