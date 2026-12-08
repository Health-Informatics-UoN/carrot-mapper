/** Registry API filter a search box value is sent as. */
export type SearchField =
  | "q"
  | "subject_label"
  | "object_label"
  | "subject_prefix"
  | "object_prefix"
  | "predicate"
  | "justification"
  | "license";

/** How the registry API matches the search text for a field. */
export type SearchMatch = "fuzzy" | "exact";

export type SearchFieldOption = {
  value: SearchField;
  label: string;
  match: SearchMatch;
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
  subject_source_version: string;
  object_source: string;
  object_source_version: string;
  published_at: string | null;
};

export type Mapping = {
  id: number;
  mapping_set: MappingSetBrief;
  subject: Term;
  /** SSSOM predicate_id CURIE, e.g. `skos:exactMatch`. */
  predicate: string;
  /** e.g. "exact match". */
  predicate_label: string;
  predicate_modifier: "" | "Not";
  object: Term;
  /** SEMAPV CURIE, e.g. `semapv:LexicalMatching`. */
  mapping_justification: string;
  /** e.g. "lexical matching". */
  mapping_justification_label: string;
  mapping_cardinality: string;
  confidence: number | null;
  author_ids: string[];
  author_labels: string[];
  creator_ids: string[];
  creator_labels: string[];
  reviewer_ids: string[];
  mapping_date: string | null;
  publication_date: string | null;
  mapping_source: string;
  mapping_provider: string;
  /** The subject vocabulary's version this mapping used, e.g. "2021 Release". */
  subject_source_version: string;
  /** The object vocabulary's version this mapping used, e.g. "v5.0 01-OCT-26". */
  object_source_version: string;
  comment: string;
  /** SSSOM slots without their own column, keyed by slot name. */
  extra_metadata: Record<string, unknown>;
  /** Carrot stores the OMOP vocabulary of the object here, e.g. `vocab:SNOMED`. */
  other: string;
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

/** Lifecycle status of a mapping set version. */
export type MappingSetStatus = "DRAFT" | "PUBLISHED" | "WITHDRAWN";

export type ImportJobStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";

/* ---- SSSOM uploads (`imports/`; registry/serializers.py) ---- */

/** A problem found in an uploaded SSSOM file. */
export type ValidationIssue = {
  level: "error" | "warning";
  code: string;
  message: string;
  line?: number;
  column?: string;
};

/**
 * The quick check of an uploaded SSSOM file (POST imports/validate/, and the
 * body of a rejected upload): its issues and what its metadata says.
 */
export type SssomUploadCheck = {
  valid: boolean;
  issues: ValidationIssue[];
  set_uri: string;
  set_version: string;
  title: string;
  /** The registry License the file's licence matched; null when none. */
  license: string | null;
  description: string;
};

/** An import job, as its submitter polls it (GET imports/{id}/). */
export type RegistryImportJob = {
  id: string;
  status: ImportJobStatus;
  origin: string;
  set_uri: string;
  set_version: string;
  validation_issues: ValidationIssue[];
  /** Written for the submitter; empty unless the job failed. */
  error_message: string;
  /** The loaded version; null until the job has succeeded. */
  mapping_set: { id: string; series: string } | null;
  created_at: string;
};

/** The import that loaded a mapping set version. */
export type ImportProvenance = {
  id: string;
  status: ImportJobStatus;
  origin: string;
  started_at: string | null;
  finished_at: string | null;
  stats: Record<string, unknown>;
};

export type MappingSetDetail = MappingSet & {
  /** SSSOM curie_map: prefix → namespace IRI. */
  curie_map: Record<string, string>;
  subject_count: number;
  object_count: number;
  has_file: boolean;
  withdrawn_at: string | null;
  withdrawal_reason: string;
  import_job: ImportProvenance | null;
  source_scan_report: number | null;
  /** Whether the caller may publish or withdraw this version. */
  can_manage: boolean;
};

export type MappingSetSeries = {
  id: string;
  set_uri: string;
  source_scan_report: number | null;
  created_at: string;
  /** Versions the caller may see, highest version first. */
  versions: MappingSetBrief[];
  /**
   * Whether the caller owns the set, so may add versions to it. Registry
   * admins and other versions' publishers may manage versions but not add them.
   */
  can_add_version: boolean;
};

/** Query parameters accepted by the registry list endpoints. */
export type RegistryListParams = Record<
  string,
  string | number | boolean | undefined
>;

export type UploadFailure = {
  ok: false;
  message: string;
  // The file's issues, when the API rejected the file or its set version.
  check?: SssomUploadCheck;
};

export type LifecycleResult =
  | { ok: true; mappingSet: MappingSetDetail }
  | { ok: false; message: string };
