/**
 * Curated SSSOM / CMR reference constants for the client-side TSV-to-SSSOM wizard.
 *
 * Kept in sync with:
 * - app/api/registry/migrations/0002_seed_reference_data.py (predicates & justifications)
 * - app/airflow/dags/libs/rules_export/sssom.py (vocabulary prefixes & namespaces)
 * - app/airflow/dags/libs/registry_import/full_validate_and_load_checks.py (reserved prefixes)
 */

export interface ControlledOption {
  id: string;
  label: string;
  description: string;
  recommended?: boolean;
}

export interface PrefixOption {
  prefix: string;
  namespace: string;
  label: string;
  /** Aliases matched when reading a vocabulary column (e.g. OHDSI vocabulary_id). */
  aliases?: string[];
}

export const BUILTIN_PREFIXES: Record<string, string> = {
  owl: "http://www.w3.org/2002/07/owl#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  semapv: "https://w3id.org/semapv/vocab/",
  skos: "http://www.w3.org/2004/02/skos/core#",
  sssom: "https://w3id.org/sssom/",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  linkml: "https://w3id.org/linkml/",
};

export const OBO_IN_OWL_PREFIX = "oboInOwl";
export const OBO_IN_OWL_IRI = "http://www.geneontology.org/formats/oboInOwl#";

export const ORCID_PREFIX = "orcid";
export const ORCID_IRI = "https://orcid.org/";

export const VOCABULARY_FALLBACK_IRI =
  "https://carrot.ac.uk/registry/vocabularies/";

export const KNOWN_PREFIX_OPTIONS: PrefixOption[] = [
  {
    prefix: "OMOP",
    namespace: "https://athena.ohdsi.org/search-terms/terms/",
    label: "OMOP Concept ID (Athena)",
    aliases: ["OMOP", "OHDSI"],
  },
  {
    prefix: "carrot",
    namespace: "https://carrot.ac.uk/registry/terms/",
    label: "Carrot source term (carrot)",
    aliases: ["carrot"],
  },
  {
    prefix: "SNOMED",
    namespace: "http://snomed.info/id/",
    label: "SNOMED CT",
    aliases: ["SNOMED", "SNOMEDCT", "SNOMED-CT", "SCTID"],
  },
  {
    prefix: "ICD10",
    namespace: "https://icd.who.int/browse10/2019/en#/",
    label: "ICD-10",
    aliases: ["ICD10", "ICD-10"],
  },
  {
    prefix: "ICD10CM",
    namespace: "https://www.icd10data.com/search?s=",
    label: "ICD-10-CM",
    aliases: ["ICD10CM", "ICD-10-CM"],
  },
  {
    prefix: "ICD9CM",
    namespace:
      "http://icd9cm.chrisendres.com/index.php?action=search&srchtext=",
    label: "ICD-9-CM",
    aliases: ["ICD9CM", "ICD-9-CM"],
  },
  {
    prefix: "LOINC",
    namespace: "https://loinc.org/",
    label: "LOINC",
    aliases: ["LOINC"],
  },
  {
    prefix: "RxNorm",
    namespace:
      "https://mor.nlm.nih.gov/RxNav/search?searchBy=RXCUI&searchTerm=",
    label: "RxNorm",
    aliases: ["RxNorm", "RXNORM"],
  },
  {
    prefix: "ATC",
    namespace: "http://www.whocc.no/atc_ddd_index/?code=",
    label: "ATC",
    aliases: ["ATC"],
  },
  {
    prefix: "MeSH",
    namespace: "http://id.nlm.nih.gov/mesh/",
    label: "MeSH",
    aliases: ["MeSH", "MESH"],
  },
  {
    prefix: "HCPCS",
    namespace: "http://purl.bioontology.org/ontology/HCPCS/",
    label: "HCPCS",
    aliases: ["HCPCS"],
  },
  {
    prefix: "CPT4",
    namespace: "https://www.aapc.com/codes/cpt-codes/",
    label: "CPT4",
    aliases: ["CPT4", "CPT-4"],
  },
  {
    prefix: "NDC",
    namespace:
      "http://www.hipaaspace.com/Medical_Billing/Coding/National.Drug.Codes/",
    label: "NDC",
    aliases: ["NDC"],
  },
  {
    prefix: "Read",
    namespace: `${VOCABULARY_FALLBACK_IRI}Read/`,
    label: "Read Codes (UK)",
    aliases: ["Read", "READ", "ReadV2", "CTV3"],
  },
  {
    prefix: "OPCS4",
    namespace: `${VOCABULARY_FALLBACK_IRI}OPCS4/`,
    label: "OPCS-4 (UK)",
    aliases: ["OPCS4", "OPCS-4"],
  },
  {
    prefix: "ICDO3",
    namespace: `${VOCABULARY_FALLBACK_IRI}ICDO3/`,
    label: "ICD-O-3",
    aliases: ["ICDO3", "ICD-O-3"],
  },
  {
    prefix: "dmd",
    namespace: `${VOCABULARY_FALLBACK_IRI}dm%2Bd/`,
    label: "dm+d (UK)",
    aliases: ["dm+d", "dmd", "DM+D"],
  },
];

export const REGISTRY_PREFIX_MAP: Record<string, string> = {
  ...BUILTIN_PREFIXES,
  [OBO_IN_OWL_PREFIX]: OBO_IN_OWL_IRI,
  [ORCID_PREFIX]: ORCID_IRI,
  ...Object.fromEntries(
    KNOWN_PREFIX_OPTIONS.map((item) => [item.prefix, item.namespace]),
  ),
};

export const PREDICATE_OPTIONS: ControlledOption[] = [
  {
    id: "skos:closeMatch",
    label: "Close match (skos:closeMatch)",
    description:
      "Similar enough to be used interchangeably in some contexts (Carrot default).",
    recommended: true,
  },
  {
    id: "skos:exactMatch",
    label: "Exact match (skos:exactMatch)",
    description: "Subject and object can be used interchangeably.",
    recommended: true,
  },
  {
    id: "skos:broadMatch",
    label: "Broad match (skos:broadMatch)",
    description: "The target (object) concept is broader than the source.",
    recommended: true,
  },
  {
    id: "skos:narrowMatch",
    label: "Narrow match (skos:narrowMatch)",
    description: "The target (object) concept is narrower than the source.",
    recommended: true,
  },
  {
    id: "skos:relatedMatch",
    label: "Related match (skos:relatedMatch)",
    description: "Associated in some unspecified way.",
    recommended: true,
  },
  {
    id: "owl:equivalentClass",
    label: "Equivalent class (owl:equivalentClass)",
    description: "Logically equivalent ontology classes.",
  },
  {
    id: "owl:sameAs",
    label: "Same as (owl:sameAs)",
    description: "The subject and object individuals are identical.",
  },
  {
    id: "rdfs:subClassOf",
    label: "Subclass of (rdfs:subClassOf)",
    description: "The subject class is a subclass of the object class.",
  },
  {
    id: "oboInOwl:hasDbXref",
    label: "Database cross-reference (oboInOwl:hasDbXref)",
    description: "Weak cross-reference between subject and object.",
  },
];

export const JUSTIFICATION_OPTIONS: ControlledOption[] = [
  {
    id: "semapv:ManualMappingCuration",
    label: "Manual mapping curation",
    description: "Mapping established by a human curator.",
    recommended: true,
  },
  {
    id: "semapv:LexicalMatching",
    label: "Lexical matching",
    description: "Matched by comparing lexical features such as labels.",
    recommended: true,
  },
  {
    id: "semapv:MappingChaining",
    label: "Mapping chaining",
    description: "Inferred by chaining existing mappings (e.g. OMOP Maps to).",
  },
  {
    id: "semapv:MappingReview",
    label: "Mapping review",
    description: "Reviewed and confirmed by a clinical/domain reviewer.",
  },
  {
    id: "semapv:LexicalSimilarityThresholdMatching",
    label: "Lexical similarity threshold",
    description: "Matched when lexical similarity exceeds a threshold.",
  },
  {
    id: "semapv:SemanticSimilarityThresholdMatching",
    label: "Semantic similarity threshold",
    description: "Matched when semantic similarity exceeds a threshold.",
  },
  {
    id: "semapv:CompositeMatching",
    label: "Composite matching",
    description: "Established using a combination of approaches.",
  },
  {
    id: "semapv:LogicalReasoning",
    label: "Logical reasoning",
    description: "Inferred by a logical reasoner.",
  },
  {
    id: "semapv:UnspecifiedMatching",
    label: "Unspecified matching",
    description: "The matching process is unknown or unspecified.",
  },
];

export const ALLOWED_PREDICATE_IDS = new Set(
  PREDICATE_OPTIONS.map((p) => p.id),
);
export const ALLOWED_JUSTIFICATION_IDS = new Set(
  JUSTIFICATION_OPTIONS.map((j) => j.id),
);

export const DEFAULT_LICENSE_IRIS: Record<string, string> = {
  "CC0-1.0": "https://spdx.org/licenses/CC0-1.0",
  "PDDL-1.0": "https://spdx.org/licenses/PDDL-1.0",
};

export const WIZARD_ACCEPT =
  ".tsv,.csv,.txt,text/tab-separated-values,text/csv,text/plain";
export const WIZARD_PREVIEW_ROW_LIMIT = 10;
export const WIZARD_LIVE_TRANSFORM_PREVIEW_ROWS = 5;

export const SEMVER_REGEX =
  /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
export const ISO_DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const ORCID_REGEX = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
export const NCNAME_REGEX = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
export const CURIE_REGEX = /^([A-Za-z_][A-Za-z0-9_.-]*):(.+)$/;
