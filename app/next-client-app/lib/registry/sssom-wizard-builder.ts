/**
 * Client-side SSSOM/TSV builder, auto-mapper, and pre-upload validator.
 *
 * Produces a Carrot Mapping Registry (CMR)-compatible `.sssom.tsv` file with
 * `#`-prefixed YAML metadata, a valid `curie_map`, and minimally quoted TSV
 * rows, mirroring the rules checked by:
 * - app/api/registry/validation.py
 * - app/airflow/dags/libs/registry_import/full_validate_and_load_checks.py
 * - app/airflow/dags/libs/rules_export/sssom.py
 */

import {
  ALLOWED_JUSTIFICATION_IDS,
  ALLOWED_PREDICATE_IDS,
  BUILTIN_PREFIXES,
  CURIE_REGEX,
  ISO_DATE_REGEX,
  KNOWN_PREFIX_OPTIONS,
  NCNAME_REGEX,
  ORCID_IRI,
  ORCID_PREFIX,
  ORCID_REGEX,
  REGISTRY_PREFIX_MAP,
  SEMVER_REGEX,
  VOCABULARY_FALLBACK_IRI,
} from "./sssom-wizard-constants";
import type { ParsedTable } from "./sssom-wizard-parser";

/* ---- Types ---- */

export type IdPrefixMode =
  | "already-curie"
  | "known-prefix"
  | "vocab-column"
  | "custom-prefix";

export interface IdPrefixConfig {
  mode: IdPrefixMode;
  /** Used when mode === "known-prefix" (e.g. "OMOP", "carrot", "SNOMED"). */
  knownPrefix: string;
  /** Used when mode === "vocab-column" (header name containing vocabulary id). */
  vocabColumn: string;
  /** Used when mode === "custom-prefix". */
  customPrefix: string;
  customNamespace: string;
}

export interface ConstantOrColumnMapping {
  mode: "column" | "constant";
  column: string;
  constantValue: string;
}

export interface WizardColumnMappings {
  subject_id: string;
  subjectPrefix: IdPrefixConfig;
  subject_label: string;
  object_id: string;
  objectPrefix: IdPrefixConfig;
  object_label: string;
  predicate_id: ConstantOrColumnMapping;
  mapping_justification: ConstantOrColumnMapping;
  // Optional SSSOM slots
  object_category: string;
  subject_source_version: string;
  object_source_version: string;
  confidence: string;
  mapping_date: string;
  comment: string;
  other: string;
}

export interface WizardMetadata {
  mapping_set_id: string;
  mapping_set_title: string;
  mapping_set_version: string;
  mapping_set_description: string;
  license_id: string;
  license_iri: string;
  creator_orcid: string;
}

export interface ConversionOptions {
  skipIncompleteRows: boolean;
  deduplicateAssertions: boolean;
}

export interface WizardIssue {
  level: "error" | "warning";
  message: string;
  rowNumber?: number;
  column?: string;
}

export interface SssomPreviewRow {
  subject_id: string;
  subject_label: string;
  predicate_id: string;
  object_id: string;
  object_label: string;
  mapping_justification: string;
}

export interface ConversionStats {
  totalInputRows: number;
  validRows: number;
  skippedIncompleteRows: number;
  deduplicatedRows: number;
  errorCount: number;
  warningCount: number;
}

export interface ConversionResult {
  ok: boolean;
  tsv: string;
  fileName: string;
  curieMap: Record<string, string>;
  columns: string[];
  previewRows: SssomPreviewRow[];
  issues: WizardIssue[];
  stats: ConversionStats;
}

/* ---- Helpers ---- */

/** Percent-encode a local CURIE segment, matching rules_export/sssom.py `_encode`. */
export function encodeCurieLocal(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Resolves a vocabulary name (e.g. "SNOMED", "dm+d", "UK Biobank") to a valid
 * `(prefix, namespace)` pair matching rules_export/sssom.py `vocabulary_prefix`.
 */
export function resolveVocabularyPrefix(vocabularyName: string): {
  prefix: string;
  namespace: string;
} {
  const trimmed = vocabularyName.trim();
  const lower = trimmed.toLowerCase();

  for (const opt of KNOWN_PREFIX_OPTIONS) {
    if (
      opt.prefix.toLowerCase() === lower ||
      opt.aliases?.some((alias) => alias.toLowerCase() === lower)
    ) {
      return { prefix: opt.prefix, namespace: opt.namespace };
    }
  }

  let prefix = trimmed.replace(/[^A-Za-z0-9_.-]/g, "_");
  if (!prefix || !/^[A-Za-z]/.test(prefix)) {
    prefix = `_${prefix}`;
  }
  return {
    prefix,
    namespace: `${VOCABULARY_FALLBACK_IRI}${encodeCurieLocal(trimmed)}/`,
  };
}

export function isValidSetVersion(version: string): boolean {
  const trimmed = version.trim();
  if (SEMVER_REGEX.test(trimmed)) return true;
  if (ISO_DATE_REGEX.test(trimmed)) {
    const parsed = new Date(`${trimmed}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(trimmed);
  }
  return false;
}

export function isValidHttpUri(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function slugifyFileName(name: string): string {
  const base = name
    .replace(/\.(sssom\.tsv|tsv|csv|txt)$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "mappings";
}

function looksLikeCurie(value: string): boolean {
  const trimmed = value.trim();
  const match = CURIE_REGEX.exec(trimmed);
  if (!match) return false;
  // Reject full URLs such as https://...
  return !match[2].startsWith("//");
}

function sampleValuesLookLikeCuries(
  rows: string[][],
  colIndex: number,
): boolean {
  if (colIndex < 0) return false;
  let checked = 0;
  let curies = 0;
  for (const row of rows.slice(0, 20)) {
    const val = (row[colIndex] ?? "").trim();
    if (!val) continue;
    checked += 1;
    if (looksLikeCurie(val)) curies += 1;
  }
  return checked > 0 && curies / checked >= 0.8;
}

function sampleValuesLookLikeIntegers(
  rows: string[][],
  colIndex: number,
): boolean {
  if (colIndex < 0) return false;
  let checked = 0;
  let ints = 0;
  for (const row of rows.slice(0, 20)) {
    const val = (row[colIndex] ?? "").trim();
    if (!val) continue;
    checked += 1;
    if (/^\d+$/.test(val)) ints += 1;
  }
  return checked > 0 && ints / checked >= 0.8;
}

function findMatchingHeader(headers: string[], candidates: string[]): string {
  const normalisedMap = new Map(
    headers.map((h) => [h.toLowerCase().replace(/[\s_-]+/g, ""), h]),
  );
  for (const candidate of candidates) {
    const key = candidate.toLowerCase().replace(/[\s_-]+/g, "");
    const found = normalisedMap.get(key);
    if (found) return found;
  }
  return "";
}

/** Detects whether the uploaded table looks like an OHDSI Usagi export. */
export function isUsagiExport(headers: string[]): boolean {
  const set = new Set(headers.map((h) => h.toLowerCase()));
  return (
    set.has("sourcecode") &&
    set.has("conceptid") &&
    (set.has("sourcename") || set.has("conceptname"))
  );
}

/**
 * Produces smart initial column mappings from header names and sample values.
 */
export function autoDetectMappings(parsed: ParsedTable): WizardColumnMappings {
  const { headers, rows } = parsed;

  const subjectIdCol = findMatchingHeader(headers, [
    "subject_id",
    "source_code",
    "sourceCode",
    "source_id",
    "code",
    "local_code",
    "term_id",
  ]);
  const subjectLabelCol = findMatchingHeader(headers, [
    "subject_label",
    "source_name",
    "sourceName",
    "source_label",
    "source_term",
    "source_description",
    "label",
    "term",
  ]);
  const objectIdCol = findMatchingHeader(headers, [
    "object_id",
    "concept_id",
    "conceptId",
    "target_concept_id",
    "targetConceptId",
    "omop_concept_id",
    "target_id",
    "target_code",
  ]);
  const objectLabelCol = findMatchingHeader(headers, [
    "object_label",
    "concept_name",
    "conceptName",
    "target_concept_name",
    "targetConceptName",
    "omop_concept_name",
    "target_label",
  ]);
  const predicateCol = findMatchingHeader(headers, ["predicate_id", "predicate"]);
  const justificationCol = findMatchingHeader(headers, [
    "mapping_justification",
    "justification",
  ]);
  const objectCategoryCol = findMatchingHeader(headers, [
    "object_category",
    "domain_id",
    "domainId",
    "concept_domain",
  ]);
  const subjectVocabCol = findMatchingHeader(headers, [
    "source_vocabulary",
    "source_vocabulary_id",
    "subject_source",
  ]);
  const objectSourceVersionCol = findMatchingHeader(headers, [
    "object_source_version",
    "vocabulary_version",
  ]);
  const subjectSourceVersionCol = findMatchingHeader(headers, [
    "subject_source_version",
    "source_vocabulary_version",
  ]);
  const confidenceCol = findMatchingHeader(headers, [
    "confidence",
    "matchScore",
    "match_score",
  ]);
  const mappingDateCol = findMatchingHeader(headers, ["mapping_date", "date"]);
  const commentCol = findMatchingHeader(headers, [
    "comment",
    "comments",
    "notes",
    "status_reason",
  ]);
  const otherCol = findMatchingHeader(headers, ["other"]);

  const subjectIdx = headers.indexOf(subjectIdCol);
  const objectIdx = headers.indexOf(objectIdCol);

  const subjectIsCurie = sampleValuesLookLikeCuries(rows, subjectIdx);
  const objectIsCurie = sampleValuesLookLikeCuries(rows, objectIdx);
  const objectLooksOmop = sampleValuesLookLikeIntegers(rows, objectIdx);

  return {
    subject_id: subjectIdCol,
    subjectPrefix: {
      mode: subjectIsCurie
        ? "already-curie"
        : subjectVocabCol
          ? "vocab-column"
          : "known-prefix",
      knownPrefix: "carrot",
      vocabColumn: subjectVocabCol,
      customPrefix: "",
      customNamespace: "",
    },
    subject_label: subjectLabelCol,
    object_id: objectIdCol,
    objectPrefix: {
      mode: objectIsCurie ? "already-curie" : "known-prefix",
      knownPrefix: objectLooksOmop || !objectIdCol ? "OMOP" : "SNOMED",
      vocabColumn: "",
      customPrefix: "",
      customNamespace: "",
    },
    object_label: objectLabelCol,
    predicate_id: {
      mode: predicateCol ? "column" : "constant",
      column: predicateCol,
      constantValue: "skos:closeMatch",
    },
    mapping_justification: {
      mode: justificationCol ? "column" : "constant",
      column: justificationCol,
      constantValue: "semapv:ManualMappingCuration",
    },
    object_category: objectCategoryCol,
    subject_source_version: subjectSourceVersionCol,
    object_source_version: objectSourceVersionCol,
    confidence: confidenceCol,
    mapping_date: mappingDateCol,
    comment: commentCol,
    other: otherCol,
  };
}

/** Applies an OHDSI Usagi preset onto an existing parsed table. */
export function applyUsagiPreset(parsed: ParsedTable): WizardColumnMappings {
  const base = autoDetectMappings(parsed);
  return {
    ...base,
    subject_id: findMatchingHeader(parsed.headers, ["sourceCode"]) || base.subject_id,
    subject_label:
      findMatchingHeader(parsed.headers, ["sourceName"]) || base.subject_label,
    object_id: findMatchingHeader(parsed.headers, ["conceptId"]) || base.object_id,
    object_label:
      findMatchingHeader(parsed.headers, ["conceptName"]) || base.object_label,
    objectPrefix: {
      mode: "known-prefix",
      knownPrefix: "OMOP",
      vocabColumn: "",
      customPrefix: "",
      customNamespace: "",
    },
    object_category:
      findMatchingHeader(parsed.headers, ["domainId"]) || base.object_category,
    confidence:
      findMatchingHeader(parsed.headers, ["matchScore"]) || base.confidence,
    comment: findMatchingHeader(parsed.headers, ["comment"]) || base.comment,
    predicate_id: {
      mode: "constant",
      column: "",
      constantValue: "skos:closeMatch",
    },
    mapping_justification: {
      mode: "constant",
      column: "",
      constantValue: "semapv:ManualMappingCuration",
    },
  };
}

/* ---- CURIE & YAML Serialisation ---- */

function buildCurieForCell(
  rawValue: string,
  row: string[],
  headerIndex: Map<string, number>,
  config: IdPrefixConfig,
  curieMap: Record<string, string>,
): { curie: string; error?: string } {
  const trimmed = rawValue.trim();
  if (!trimmed) return { curie: "" };

  if (config.mode === "already-curie") {
    const match = CURIE_REGEX.exec(trimmed);
    if (!match || match[2].startsWith("//")) {
      return {
        curie: trimmed,
        error: `Value "${trimmed}" is not a valid CURIE (expected prefix:local_id).`,
      };
    }
    const prefix = match[1];
    if (REGISTRY_PREFIX_MAP[prefix]) {
      curieMap[prefix] = REGISTRY_PREFIX_MAP[prefix];
    } else if (!curieMap[prefix]) {
      curieMap[prefix] = `${VOCABULARY_FALLBACK_IRI}${encodeCurieLocal(prefix)}/`;
    }
    return { curie: trimmed };
  }

  if (config.mode === "known-prefix") {
    const prefix = config.knownPrefix;
    const ns = REGISTRY_PREFIX_MAP[prefix];
    if (!prefix || !ns) {
      return { curie: "", error: `Unknown vocabulary prefix "${prefix}".` };
    }
    curieMap[prefix] = ns;
    // If the cell already starts with `${prefix}:`, keep it without doubling.
    const local = trimmed.startsWith(`${prefix}:`)
      ? trimmed.slice(prefix.length + 1)
      : trimmed;
    if (!local) {
      return { curie: "", error: `Empty local identifier after "${prefix}:".` };
    }
    return { curie: `${prefix}:${encodeCurieLocal(local)}` };
  }

  if (config.mode === "vocab-column") {
    const vocabIdx = headerIndex.get(config.vocabColumn);
    const vocabRaw = vocabIdx !== undefined ? (row[vocabIdx] ?? "").trim() : "";
    if (!vocabRaw) {
      return {
        curie: "",
        error: `Missing vocabulary value in column "${config.vocabColumn}".`,
      };
    }
    const { prefix, namespace } = resolveVocabularyPrefix(vocabRaw);
    curieMap[prefix] = namespace;
    return { curie: `${prefix}:${encodeCurieLocal(trimmed)}` };
  }

  // custom-prefix
  const prefix = config.customPrefix.trim();
  const namespace = config.customNamespace.trim();
  if (!NCNAME_REGEX.test(prefix)) {
    return {
      curie: "",
      error: `Custom prefix "${prefix}" must start with a letter or underscore and contain only letters, digits, _, ., or -.`,
    };
  }
  if (BUILTIN_PREFIXES[prefix] || (REGISTRY_PREFIX_MAP[prefix] && REGISTRY_PREFIX_MAP[prefix] !== namespace)) {
    return {
      curie: "",
      error: `Prefix "${prefix}" is reserved by the registry; pick a different prefix name.`,
    };
  }
  if (!isValidHttpUri(namespace)) {
    return {
      curie: "",
      error: `Custom namespace "${namespace}" must be a valid http(s) URI.`,
    };
  }
  curieMap[prefix] = namespace;
  return { curie: `${prefix}:${encodeCurieLocal(trimmed)}` };
}

/** Escapes a scalar string for safe single-line YAML output. */
function yamlQuote(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

/** Minimal RFC-4180 TSV quoting matching Python csv.QUOTE_MINIMAL with `\t`. */
function tsvCell(value: string): string {
  if (/[\t\r\n"]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/* ---- Main Builder ---- */

const MAX_RECORDED_ISSUES = 100;

export function buildSssomTsv(
  parsed: ParsedTable,
  mappings: WizardColumnMappings,
  metadata: WizardMetadata,
  options: ConversionOptions,
): ConversionResult {
  const issues: WizardIssue[] = [];
  let errorCount = 0;
  let warningCount = 0;

  const addIssue = (issue: WizardIssue) => {
    if (issue.level === "error") errorCount += 1;
    else warningCount += 1;
    if (issues.length < MAX_RECORDED_ISSUES) {
      issues.push(issue);
    }
  };

  // 1. Validate set-level metadata (mirrors app/api/registry/validation.py)
  const setUri = metadata.mapping_set_id.trim();
  const setTitle = metadata.mapping_set_title.trim();
  const setVersion = metadata.mapping_set_version.trim();
  const setDescription = metadata.mapping_set_description.trim();
  const licenseIri = metadata.license_iri.trim();
  const creatorOrcid = metadata.creator_orcid.trim();

  if (!setUri) {
    addIssue({
      level: "error",
      column: "mapping_set_id",
      message: "Mapping set ID (URI) is required.",
    });
  } else if (!isValidHttpUri(setUri)) {
    addIssue({
      level: "error",
      column: "mapping_set_id",
      message: "Mapping set ID must be a valid http:// or https:// URI.",
    });
  }

  if (!setTitle) {
    addIssue({
      level: "error",
      column: "mapping_set_title",
      message: "Mapping set title is required.",
    });
  }

  if (!setVersion) {
    addIssue({
      level: "error",
      column: "mapping_set_version",
      message: "Mapping set version is required.",
    });
  } else if (!isValidSetVersion(setVersion)) {
    addIssue({
      level: "error",
      column: "mapping_set_version",
      message:
        "Version must be SemVer MAJOR.MINOR.PATCH (e.g. 1.0.0) or an ISO date (YYYY-MM-DD).",
    });
  }

  if (!licenseIri) {
    addIssue({
      level: "error",
      column: "license",
      message: "Select an open licence accepted by the Registry.",
    });
  }

  if (creatorOrcid && !ORCID_REGEX.test(creatorOrcid)) {
    addIssue({
      level: "error",
      column: "creator_id",
      message: "ORCID iD must have the format 0000-0000-0000-0000.",
    });
  }

  // 2. Validate required column selections
  const headerIndex = new Map(parsed.headers.map((h, i) => [h, i]));
  const getCell = (row: string[], colName: string): string => {
    if (!colName) return "";
    const idx = headerIndex.get(colName);
    return idx === undefined ? "" : (row[idx] ?? "").trim();
  };

  if (!mappings.subject_id) {
    addIssue({
      level: "error",
      column: "subject_id",
      message: "Map a column to subject_id (source code/identifier).",
    });
  }
  if (!mappings.object_id) {
    addIssue({
      level: "error",
      column: "object_id",
      message: "Map a column to object_id (target concept identifier).",
    });
  }
  if (mappings.predicate_id.mode === "column" && !mappings.predicate_id.column) {
    addIssue({
      level: "error",
      column: "predicate_id",
      message: "Select a column or a constant value for predicate_id.",
    });
  }
  if (
    mappings.mapping_justification.mode === "column" &&
    !mappings.mapping_justification.column
  ) {
    addIssue({
      level: "error",
      column: "mapping_justification",
      message: "Select a column or a constant value for mapping_justification.",
    });
  }

  // 3. Transform & validate rows
  const curieMap: Record<string, string> = {};
  if (creatorOrcid && ORCID_REGEX.test(creatorOrcid)) {
    curieMap[ORCID_PREFIX] = ORCID_IRI;
  }

  const seenAssertions = new Set<string>();
  const outputRows: Record<string, string>[] = [];
  let skippedIncompleteRows = 0;
  let deduplicatedRows = 0;

  for (let i = 0; i < parsed.rows.length; i++) {
    const row = parsed.rows[i];
    const rowNumber = i + 2; // 1-indexed, accounting for header row

    const rawSubject = getCell(row, mappings.subject_id);
    const rawObject = getCell(row, mappings.object_id);
    const predicate =
      mappings.predicate_id.mode === "constant"
        ? mappings.predicate_id.constantValue
        : getCell(row, mappings.predicate_id.column);
    const justification =
      mappings.mapping_justification.mode === "constant"
        ? mappings.mapping_justification.constantValue
        : getCell(row, mappings.mapping_justification.column);

    if (!rawSubject || !rawObject || !predicate || !justification) {
      if (options.skipIncompleteRows) {
        skippedIncompleteRows += 1;
        continue;
      }
      addIssue({
        level: "error",
        rowNumber,
        message: `Missing required value (${[
          !rawSubject && "subject_id",
          !rawObject && "object_id",
          !predicate && "predicate_id",
          !justification && "mapping_justification",
        ]
          .filter(Boolean)
          .join(", ")}).`,
      });
      continue;
    }

    const subj = buildCurieForCell(
      rawSubject,
      row,
      headerIndex,
      mappings.subjectPrefix,
      curieMap,
    );
    if (subj.error) {
      addIssue({
        level: "error",
        rowNumber,
        column: "subject_id",
        message: subj.error,
      });
      continue;
    }

    const obj = buildCurieForCell(
      rawObject,
      row,
      headerIndex,
      mappings.objectPrefix,
      curieMap,
    );
    if (obj.error) {
      addIssue({
        level: "error",
        rowNumber,
        column: "object_id",
        message: obj.error,
      });
      continue;
    }

    if (!ALLOWED_PREDICATE_IDS.has(predicate)) {
      addIssue({
        level: "error",
        rowNumber,
        column: "predicate_id",
        message: `Predicate "${predicate}" is not in the Registry's allowed predicate list.`,
      });
      continue;
    }
    const predPrefix = predicate.split(":")[0];
    if (REGISTRY_PREFIX_MAP[predPrefix]) {
      curieMap[predPrefix] = REGISTRY_PREFIX_MAP[predPrefix];
    }

    if (!ALLOWED_JUSTIFICATION_IDS.has(justification)) {
      addIssue({
        level: "error",
        rowNumber,
        column: "mapping_justification",
        message: `Justification "${justification}" is not in the Registry's allowed justification list.`,
      });
      continue;
    }
    const justPrefix = justification.split(":")[0];
    if (REGISTRY_PREFIX_MAP[justPrefix]) {
      curieMap[justPrefix] = REGISTRY_PREFIX_MAP[justPrefix];
    }

    // Deduplicate identical assertions (subject, predicate, object, justification)
    const assertionKey = `${subj.curie}\0${predicate}\0${obj.curie}\0${justification}`;
    if (seenAssertions.has(assertionKey)) {
      if (options.deduplicateAssertions) {
        deduplicatedRows += 1;
        continue;
      }
      addIssue({
        level: "error",
        rowNumber,
        message: `Duplicate mapping assertion (${subj.curie} ${predicate} ${obj.curie}). Enable deduplication or remove duplicate rows.`,
      });
      continue;
    }
    seenAssertions.add(assertionKey);

    let confidence = getCell(row, mappings.confidence);
    if (confidence) {
      const parsedNum = Number(confidence);
      if (Number.isNaN(parsedNum) || parsedNum < 0 || parsedNum > 1) {
        addIssue({
          level: "warning",
          rowNumber,
          column: "confidence",
          message: `Confidence "${confidence}" is outside [0, 1] and was cleared.`,
        });
        confidence = "";
      } else {
        confidence = String(parsedNum);
      }
    }

    let mappingDate = getCell(row, mappings.mapping_date);
    if (mappingDate && !ISO_DATE_REGEX.test(mappingDate)) {
      addIssue({
        level: "warning",
        rowNumber,
        column: "mapping_date",
        message: `Mapping date "${mappingDate}" is not YYYY-MM-DD and was cleared.`,
      });
      mappingDate = "";
    }

    const subjectLabel =
      getCell(row, mappings.subject_label) || rawSubject;
    const objectLabel = getCell(row, mappings.object_label);

    outputRows.push({
      subject_id: subj.curie,
      subject_label: subjectLabel,
      predicate_id: predicate,
      object_id: obj.curie,
      object_label: objectLabel,
      object_category: getCell(row, mappings.object_category),
      subject_source_version: getCell(row, mappings.subject_source_version),
      object_source_version: getCell(row, mappings.object_source_version),
      mapping_justification: justification,
      confidence,
      mapping_date: mappingDate,
      comment: getCell(row, mappings.comment),
      other: getCell(row, mappings.other),
    });
  }

  if (outputRows.length === 0) {
    addIssue({
      level: "error",
      message: "No valid mapping rows were produced. Check your column mappings and input file.",
    });
  }

  // 4. Decide columns (always keep required + subject_label; include optional if populated)
  const orderedCandidateColumns = [
    "subject_id",
    "subject_label",
    "predicate_id",
    "object_id",
    "object_label",
    "object_category",
    "subject_source_version",
    "object_source_version",
    "mapping_justification",
    "confidence",
    "mapping_date",
    "comment",
    "other",
  ];
  const alwaysKeep = new Set([
    "subject_id",
    "subject_label",
    "predicate_id",
    "object_id",
    "mapping_justification",
  ]);
  const columns = orderedCandidateColumns.filter(
    (col) => alwaysKeep.has(col) || outputRows.some((r) => r[col] !== ""),
  );

  // 5. Serialise `#`-prefixed YAML metadata block
  // Exclude built-in prefixes from curie_map? Actually SSSOM allows declaring them
  // with their exact built-in namespace (rules_export/sssom.py declares skos & semapv).
  const yamlLines: string[] = [];
  yamlLines.push(`#mapping_set_id: ${yamlQuote(setUri)}`);
  yamlLines.push(`#mapping_set_version: ${yamlQuote(setVersion)}`);
  yamlLines.push(`#mapping_set_title: ${yamlQuote(setTitle)}`);
  if (setDescription) {
    yamlLines.push(`#mapping_set_description: ${yamlQuote(setDescription)}`);
  }
  yamlLines.push(`#license: ${yamlQuote(licenseIri)}`);
  yamlLines.push(`#publication_date: ${yamlQuote(new Date().toISOString().slice(0, 10))}`);
  if (creatorOrcid && ORCID_REGEX.test(creatorOrcid)) {
    yamlLines.push("#creator_id:");
    yamlLines.push(`#  - ${yamlQuote(`${ORCID_PREFIX}:${creatorOrcid}`)}`);
  }
  yamlLines.push("#curie_map:");
  for (const prefix of Object.keys(curieMap).sort()) {
    yamlLines.push(`#  ${prefix}: ${yamlQuote(curieMap[prefix])}`);
  }

  // 6. Serialise TSV body
  const tsvLines: string[] = [
    ...yamlLines,
    columns.join("\t"),
    ...outputRows.map((row) => columns.map((col) => tsvCell(row[col] ?? "")).join("\t")),
  ];

  const tsv = `${tsvLines.join("\n")}\n`;
  const fileName = `${slugifyFileName(setTitle || "mappings")}.sssom.tsv`;

  return {
    ok: errorCount === 0 && outputRows.length > 0,
    tsv,
    fileName,
    curieMap,
    columns,
    previewRows: outputRows.slice(0, 5).map((r) => ({
      subject_id: r.subject_id,
      subject_label: r.subject_label,
      predicate_id: r.predicate_id,
      object_id: r.object_id,
      object_label: r.object_label,
      mapping_justification: r.mapping_justification,
    })),
    issues,
    stats: {
      totalInputRows: parsed.rows.length,
      validRows: outputRows.length,
      skippedIncompleteRows,
      deduplicatedRows,
      errorCount,
      warningCount,
    },
  };
}
