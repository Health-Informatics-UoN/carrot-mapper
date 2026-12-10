interface ScanReport {
  id: number;
  dataset: string;
  description: string | null;
  parent_dataset: DatasetStrict;
  data_partner: string;
  mapping_status: {
    value: string;
  };
  upload_status?: {
    value: string;
  };
  upload_status_details: string;
  created_at: Date;
  hidden: boolean;
  visibility: string;
  author: User;
  viewers: User[];
  editors: User[];
}

interface ScanReportTable {
  id: number;
  created_at: Date;
  updated_at: Date;
  name: string;
  scan_report: number;
  person_id: ScanReportField | null;
  date_event: ScanReportField | null;
  permissions: Permission[];
  jobs: Job[];
  trigger_reuse: boolean;
  table_role: TableRole;
  type_concept: number | null;
}

type TableRole = "standard" | "death" | "note" | "note_nlp";

interface ConceptSummary {
  concept_id: number;
  concept_name: string | null;
}

// Limits a concept lookup to an OMOP domain and / or vocabulary
interface ConceptFilter {
  domainId?: string;
  vocabularyId?: string;
}

// An OMOP field a note / note_nlp table can map at table level
interface TableFieldSpec {
  omop_field: string;
  required: boolean;
  source: boolean; // can take a source field
  constant: boolean; // can take a constant value
  concept: boolean; // the constant must be a concept id
  values: boolean; // can take the concepts mapped to a column's values
  vocabulary: boolean; // can take a vocabulary's codes, looked up by Transform
}

interface TableFieldMapping {
  omop_field: string;
  source_field: number | null;
  source_field_name: string | null;
  constant_value: string | null;
  concept_name: string | null;
  map_values: boolean;
  // The vocabulary whose codes the column holds (note_nlp_concept_id only)
  vocabulary_id: string | null;
  // With map_values: how many of the column's values have a concept
  values_total?: number;
  values_mapped?: number;
}

// A column of a note / note_nlp table. What it's used for is in the table's
// mappings (those whose source_field it is) and map_to_concepts.
interface NoteTableColumn {
  id: number;
  name: string;
  setting: "person_id" | "date_event" | null;
  // Note tables: its concepts make records, as on a standard table
  map_to_concepts: boolean;
  // Whether concepts can be mapped to it; if not, any it has aren't used
  takes_concepts: boolean;
  values_total: number; // only counted if it takes concepts
  values_mapped: number;
  field_concepts: number; // concepts on the column itself
}

// What to use a column for, replacing its current uses
interface ColumnUsesInput {
  uses: {
    omop_field: string;
    map_values?: boolean;
    vocabulary_id?: string | null;
  }[];
  map_to_concepts: boolean;
}

interface TableFieldMappings {
  fields: TableFieldSpec[];
  mappings: TableFieldMapping[];
  columns: NoteTableColumn[];
  // Why the table would be left out of the exported rules (empty if it isn't)
  export_problems: NoteTableExportProblem[];
}

// Something to set before a note / note_nlp table is fully exported, and where
// it's set: Configure Table, the table's columns, or a column's values
interface NoteTableExportProblem {
  message: string;
  where: "table" | "fields" | "values";
}

// A note / note_nlp table as listed on the rules page
interface NoteTableSummary {
  id: number;
  name: string;
  table_role: "note" | "note_nlp";
  type_concept_id: number | null;
  mappings: TableFieldMapping[];
  export_problems: NoteTableExportProblem[];
}

interface FixedValueInput {
  omop_field: string;
  constant_value: string | null; // null clears it
}

interface NlpExclusion {
  source_field: number;
  source_field_name: string;
  excluded_values: string[];
}

interface NlpSettings {
  source_domain_concept: ConceptSummary | null;
  relationship_concept: ConceptSummary | null;
  reverse_relationship_concept: ConceptSummary | null;
  exclusions: NlpExclusion[];
}

interface NlpSettingsInput {
  source_domain_concept: number | null;
  relationship_concept: number | null;
  reverse_relationship_concept: number | null;
  exclusions: { source_field: number; excluded_values: string[] }[];
}

interface ScanReportField {
  id: number;
  created_at: Date;
  updated_at: Date;
  name: string;
  description_column: string;
  type_column: string;
  max_length: number;
  nrows: number;
  nrows_checked: number;
  fraction_empty: string;
  nunique_values: number;
  fraction_unique: string;
  ignore_column: boolean | null;
  is_patient_id: boolean;
  is_ignore: boolean;
  classification_system: string | null;
  pass_from_source: boolean;
  concept_id: number;
  concepts?: Concept[];
  permissions: Permission[];
  field_description: string | null;
  scan_report_table: number;
}

interface ScanReportConcept {
  id: number;
  object_id: number;
  creation_type: "V" | "M" | "R" | "X";
  concept: Concept | number;
  content_type: number;
}

interface ScanReportConceptV3 {
  id: number;
  object_id: number;
  creation_type: "V" | "M" | "R" | "X";
  concept: Concept;
  content_type: number;
}

interface ScanReportConceptDetailV3 extends ScanReportConceptV3 {
  created_at: Date;
  created_by: User;
  confidence: number;
  description: string;
  mapping_tool: string;
  mapping_tool_version: string;
  concept: ConceptDetail;
}

interface ScanReportValue {
  id: number;
  value: string;
  frequency: number;
  value_description: string;
  scan_report_field: number;
  // TODO: These should be added in a inherited type, as they are not returned from the API.
  concepts?: Concept[];
  permissions: Permission[];
}

interface ScanReportValueV3 {
  id: number;
  value: string;
  frequency: number;
  value_description: string;
  scan_report_field: number;
  concepts: ScanReportConceptV3[];
  mapping_recommendations: MappingRecommendation[];
}

interface ScanReportFieldV3 {
  id: number;
  name: string;
  description_column: string;
  type_column: string;
  concepts: ScanReportConceptV3[];
  mapping_recommendations: MappingRecommendation[];
}

type ConceptTableAction =
  | { type: "add"; rowId: number; concept: ScanReportConceptV3 }
  | { type: "delete"; rowId: number; conceptId: number };
