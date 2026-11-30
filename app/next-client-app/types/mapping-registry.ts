export type SearchField =
  | "sourceTerm"
  | "conceptId"
  | "mappingSet"
  | "vocabulary"
  | "vocabularyVersion"
  | "canonicalIri"
  | "license"
  | "predicate"
  | "justification"
  | "publisher"
  | "mappingSetVersion";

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
  mappings: Mapping[];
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
