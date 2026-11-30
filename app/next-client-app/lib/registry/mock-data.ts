/*
 * Demo data for the UI PR only. Nothing outside hooks/useRegistrySearch.ts may
 * import from this file, so the integration PR can delete it without touching
 * any component.
 */
import type {
  Mapping,
  MappingSet,
  MappingSetSeries,
  MappingSetSummary,
  RegistryStats,
} from "../../types/mapping-registry";

const RAW_MAPPINGS: Omit<Mapping, "seriesId">[] = [
  {
    id: "map-001",
    mappingSetId: "set-001",
    sourceTerm: "Diabetes",
    subjectId: "SITE_A:DM01",
    canonicalIri: "https://example.org/terms/diabetes",
    targetConcept: "Diabetes mellitus",
    conceptId: "201820",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher A",
    mappingSet: "Clinical terminology mappings",
    mappingSetVersion: "1.0.0",
    predicate: "skos:exactMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC-BY-4.0",
    publishedAt: "2026-10-11",
  },
  {
    id: "map-002",
    mappingSetId: "set-002",
    sourceTerm: "Diabetes",
    subjectId: "SITE_B:DM02",
    canonicalIri: "https://example.org/terms/diabetes",
    targetConcept: "Type 2 diabetes mellitus",
    conceptId: "201826",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher B",
    mappingSet: "Metabolic conditions",
    mappingSetVersion: "2.1.0",
    predicate: "skos:closeMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC0-1.0",
    publishedAt: "2026-10-19",
  },
  {
    id: "map-003",
    mappingSetId: "set-003",
    sourceTerm: "Diabetes",
    subjectId: "SITE_C:DM03",
    canonicalIri: "https://example.org/terms/diabetes",
    targetConcept: "Diabetes mellitus",
    conceptId: "201820",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher C",
    mappingSet: "Community OMOP mappings",
    mappingSetVersion: "1.2.0",
    predicate: "skos:exactMatch",
    justification: "semapv:LexicalMatching",
    license: "ODbL-1.0",
    publishedAt: "2026-11-02",
  },
  {
    id: "map-004",
    mappingSetId: "set-004",
    sourceTerm: "Diabetes",
    subjectId: "SITE_D:DM04",
    canonicalIri: "https://example.org/terms/diabetes",
    targetConcept: "Diabetes mellitus type 1",
    conceptId: "201254",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher D",
    mappingSet: "Endocrinology source terms",
    mappingSetVersion: "0.9.0",
    predicate: "skos:relatedMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC-BY-4.0",
    publishedAt: "2026-11-08",
  },
  {
    id: "map-005",
    mappingSetId: "set-001",
    sourceTerm: "Hypertension",
    subjectId: "SITE_A:HT01",
    canonicalIri: "https://example.org/terms/hypertension",
    targetConcept: "Hypertensive disorder",
    conceptId: "316866",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher A",
    mappingSet: "Clinical terminology mappings",
    mappingSetVersion: "1.0.0",
    predicate: "skos:exactMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC-BY-4.0",
    publishedAt: "2026-10-11",
  },
  {
    id: "map-006",
    mappingSetId: "set-005",
    sourceTerm: "Hypertension",
    subjectId: "SITE_E:HT02",
    canonicalIri: "https://example.org/terms/hypertension",
    targetConcept: "Essential hypertension",
    conceptId: "320128",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher E",
    mappingSet: "Cardiovascular mappings",
    mappingSetVersion: "1.1.0",
    predicate: "skos:closeMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC0-1.0",
    publishedAt: "2026-11-10",
  },
  {
    id: "map-007",
    mappingSetId: "set-003",
    sourceTerm: "Asthma",
    subjectId: "SITE_C:AS01",
    canonicalIri: "https://example.org/terms/asthma",
    targetConcept: "Asthma",
    conceptId: "317009",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher C",
    mappingSet: "Community OMOP mappings",
    mappingSetVersion: "1.2.0",
    predicate: "skos:exactMatch",
    justification: "semapv:LexicalMatching",
    license: "ODbL-1.0",
    publishedAt: "2026-11-02",
  },
  {
    id: "map-008",
    mappingSetId: "set-006",
    sourceTerm: "Asthma",
    subjectId: "SITE_F:AS02",
    canonicalIri: "https://example.org/terms/asthma",
    targetConcept: "Asthma",
    conceptId: "317009",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher F",
    mappingSet: "Respiratory cohort mappings",
    mappingSetVersion: "1.0.0",
    predicate: "skos:exactMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC0-1.0",
    publishedAt: "2026-11-14",
  },
  {
    id: "map-009",
    mappingSetId: "set-001",
    sourceTerm: "Chronic kidney disease",
    subjectId: "SITE_A:CKD01",
    canonicalIri: "https://example.org/terms/ckd",
    targetConcept: "Chronic kidney disease",
    conceptId: "46271022",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher A",
    mappingSet: "Clinical terminology mappings",
    mappingSetVersion: "1.0.0",
    predicate: "skos:exactMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC-BY-4.0",
    publishedAt: "2026-10-11",
  },
  {
    id: "map-010",
    mappingSetId: "set-007",
    sourceTerm: "Chronic kidney disease",
    subjectId: "SITE_G:CKD02",
    canonicalIri: "https://example.org/terms/ckd",
    targetConcept: "Chronic kidney disease stage 3",
    conceptId: "443611",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher G",
    mappingSet: "Renal registry mappings",
    mappingSetVersion: "2.0.0",
    predicate: "skos:relatedMatch",
    justification: "semapv:ManualMappingCuration",
    license: "CC-BY-4.0",
    publishedAt: "2026-11-15",
  },
  {
    id: "map-011",
    mappingSetId: "set-003",
    sourceTerm: "Headache",
    subjectId: "SITE_C:HD01",
    canonicalIri: "https://example.org/terms/headache",
    targetConcept: "Headache",
    conceptId: "378253",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-09",
    publisher: "Researcher C",
    mappingSet: "Community OMOP mappings",
    mappingSetVersion: "1.2.0",
    predicate: "skos:exactMatch",
    justification: "semapv:LexicalMatching",
    license: "ODbL-1.0",
    publishedAt: "2026-11-02",
  },
  // Older versions, so some mapping sets have a version history.
  {
    id: "map-012",
    mappingSetId: "set-008",
    sourceTerm: "Diabetes",
    subjectId: "SITE_A:DM01",
    canonicalIri: "https://example.org/terms/diabetes",
    targetConcept: "Diabetes mellitus",
    conceptId: "201820",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-03",
    publisher: "Researcher A",
    mappingSet: "Clinical terminology mappings",
    mappingSetVersion: "0.9.0",
    predicate: "skos:closeMatch",
    justification: "semapv:LexicalMatching",
    license: "CC-BY-4.0",
    publishedAt: "2026-06-02",
  },
  {
    id: "map-013",
    mappingSetId: "set-009",
    sourceTerm: "Asthma",
    subjectId: "COMMUNITY:AST",
    canonicalIri: "https://example.org/terms/asthma",
    targetConcept: "Asthma",
    conceptId: "317009",
    vocabulary: "SNOMED",
    vocabularyVersion: "2025-03",
    publisher: "Researcher C",
    mappingSet: "Community OMOP mappings",
    mappingSetVersion: "1.1.0",
    predicate: "skos:exactMatch",
    justification: "semapv:LexicalMatching",
    license: "ODbL-1.0",
    publishedAt: "2026-08-20",
  },
  {
    id: "map-014",
    mappingSetId: "set-010",
    sourceTerm: "Asthma",
    subjectId: "COMMUNITY:AST",
    canonicalIri: "https://example.org/terms/asthma",
    targetConcept: "Asthma",
    conceptId: "317009",
    vocabulary: "SNOMED",
    vocabularyVersion: "2024-09",
    publisher: "Researcher C",
    mappingSet: "Community OMOP mappings",
    mappingSetVersion: "1.0.0",
    predicate: "skos:closeMatch",
    justification: "semapv:ManualMappingCuration",
    license: "ODbL-1.0",
    publishedAt: "2026-05-04",
  },
];

export const MOCK_DESCRIPTIONS: Record<string, string> = {
  "Clinical terminology mappings":
    "Reusable terminology mappings for clinical source data.",
  "Metabolic conditions":
    "Mappings for source terms describing metabolic disorders.",
  "Community OMOP mappings":
    "Community-contributed mappings to OMOP vocabulary concepts.",
  "Endocrinology source terms": "Endocrinology source term mapping examples.",
  "Cardiovascular mappings":
    "Terminology mappings for cardiovascular source datasets.",
  "Respiratory cohort mappings":
    "Mappings for respiratory data standardisation.",
  "Renal registry mappings":
    "Published mappings for renal and kidney-related data.",
};

// A mapping set (series) is identified by title + publisher; each distinct
// mappingSetId within it is one version.
const seriesKey = (mapping: { mappingSet: string; publisher: string }) =>
  `${mapping.mappingSet}::${mapping.publisher}`;

const SERIES_IDS: Map<string, string> = (() => {
  const ids = new Map<string, string>();
  RAW_MAPPINGS.forEach((mapping) => {
    const key = seriesKey(mapping);
    if (!ids.has(key)) {
      ids.set(key, `series-${String(ids.size + 1).padStart(3, "0")}`);
    }
  });
  return ids;
})();

export const MOCK_MAPPINGS: Mapping[] = RAW_MAPPINGS.map((mapping) => ({
  ...mapping,
  seriesId: SERIES_IDS.get(seriesKey(mapping))!,
}));

export const MOCK_MAPPING_SETS: MappingSet[] = (() => {
  const sets = new Map<string, MappingSet>();
  MOCK_MAPPINGS.forEach((mapping) => {
    let set = sets.get(mapping.mappingSetId);
    if (!set) {
      set = {
        id: mapping.mappingSetId,
        seriesId: mapping.seriesId,
        title: mapping.mappingSet,
        version: mapping.mappingSetVersion,
        publisher: mapping.publisher,
        license: mapping.license,
        publishedAt: mapping.publishedAt,
        description:
          MOCK_DESCRIPTIONS[mapping.mappingSet] ??
          "Published source-to-OMOP mappings.",
        mappings: [],
      };
      sets.set(mapping.mappingSetId, set);
    }
    set.mappings.push(mapping);
  });
  return Array.from(sets.values());
})();

function compareVersionsDesc(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export const MOCK_MAPPING_SET_SERIES: MappingSetSeries[] = (() => {
  const series = new Map<string, MappingSetSeries>();
  MOCK_MAPPING_SETS.forEach((set) => {
    let entry = series.get(set.seriesId);
    if (!entry) {
      entry = {
        id: set.seriesId,
        title: set.title,
        publisher: set.publisher,
        description: set.description,
        versions: [],
      };
      series.set(set.seriesId, entry);
    }
    entry.versions.push(set);
  });
  series.forEach((entry) =>
    entry.versions.sort((a, b) => compareVersionsDesc(a.version, b.version)),
  );
  return Array.from(series.values());
})();

// The mapping-sets list shows one row per set: its latest version.
export function summariseSeries(series: MappingSetSeries): MappingSetSummary {
  return { ...series.versions[0], versionCount: series.versions.length };
}

// Ids of the newest version of every mapping set.
const LATEST_VERSION_IDS = new Set(
  MOCK_MAPPING_SET_SERIES.map((series) => series.versions[0].id),
);

/** Whether the mapping belongs to the newest version of its mapping set. */
export function isInLatestVersion(mapping: Mapping): boolean {
  return LATEST_VERSION_IDS.has(mapping.mappingSetId);
}

// Explicitly demo data: these numbers must never be shown as live Registry stats.
// Mappings are counted once, from each set's latest version.
export const MOCK_STATS: RegistryStats = {
  totalMappings: MOCK_MAPPINGS.filter(isInLatestVersion).length,
  totalSets: MOCK_MAPPING_SET_SERIES.length,
};

export function getMappingById(id: string): Mapping | null {
  return MOCK_MAPPINGS.find((mapping) => mapping.id === id) ?? null;
}

export function getMappingSetById(id: string): MappingSet | null {
  return MOCK_MAPPING_SETS.find((mappingSet) => mappingSet.id === id) ?? null;
}

export function getMappingSetSeriesById(id: string): MappingSetSeries | null {
  return MOCK_MAPPING_SET_SERIES.find((series) => series.id === id) ?? null;
}

export function getAlternativeMappings(mapping: Mapping): Mapping[] {
  const sourceTerm = mapping.sourceTerm.toLowerCase();
  return MOCK_MAPPINGS.filter(
    (candidate) =>
      candidate.id !== mapping.id &&
      candidate.sourceTerm.toLowerCase() === sourceTerm,
  );
}
