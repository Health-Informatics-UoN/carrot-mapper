// The OMOP fields a note / note_nlp table's columns can be used for, in plain
// words. Which of them a column can fill, and how, comes from the API.
type NoteRole = "note" | "note_nlp";
export type FieldUseHow = "copy" | "values" | "vocabulary";

export interface NoteFieldMeta {
  label: string;
  help: string;
  vocabulary?: { label: string; help: string };
  values?: { label: string; help: string };
}

export const NOTE_ROLE_LABELS: Record<NoteRole, string> = {
  note: "Note table",
  note_nlp: "Note NLP table",
};

export const NOTE_FIELDS: Record<NoteRole, Record<string, NoteFieldMeta>> = {
  note: {
    note_id: {
      label: "Note ID",
      help: "Identifies each note. NLP tables link their terms to notes by it.",
    },
    note_text: { label: "Note text", help: "The text of the note." },
    note_title: { label: "Note title", help: "The title of the note." },
    note_source_value: {
      label: "Source value",
      help: "The note's type or identifier, as it is in the source data.",
    },
    note_class_concept_id: {
      label: "Type of note",
      help: "The kind of note, e.g. a discharge summary.",
    },
    encoding_concept_id: {
      label: "Text encoding",
      help: "The text's character encoding. 32678 is UTF-8, the usual one.",
    },
    language_concept_id: {
      label: "Language",
      help: "The concept of the language the note is written in.",
    },
  },
  note_nlp: {
    note_id: {
      label: "Note ID",
      help: "Foreign key linking each term to its source note in the note table.",
    },
    note_nlp_concept_id: {
      label: "Term code",
      help: "Gives each term's concept and derived domain records.",
      vocabulary: {
        label: "Term code (vocabulary lookup)",
        help: "Standard vocabulary codes (e.g. SNOMED, RxNorm) looked up automatically to produce concepts and derived domain records.",
      },
      values: {
        label: "Term concept (manual mapping)",
        help: "Custom or uncoded values mapped manually to OMOP concepts to produce note_nlp_concept_id and derived domain records.",
      },
    },
    lexical_variant: {
      label: "Lexical variant",
      help: "Exact text span extracted from the note.",
    },
    nlp_datetime: {
      label: "NLP date/time",
      help: "When the NLP pipeline ran (not the note/clinical date, which is set via Date Event).",
    },
    snippet: {
      label: "Snippet",
      help: "Window of surrounding text around the extracted term.",
    },
    offset: {
      label: "Offset",
      help: "Character offset (position) of the term within the note.",
    },
    nlp_system: {
      label: "NLP system",
      help: "Name and version of the NLP tool that extracted the term.",
    },
    section_concept_id: {
      label: "Note section",
      help: "Document section where the term appeared (mapped to OMOP concepts).",
    },
    term_temporal: {
      label: "Temporal modifier",
      help: "Temporal context of the term, e.g. historical, current, or future.",
    },
    term_modifiers: {
      label: "Term modifiers",
      help: "Additional NLP qualifiers (e.g. negation, certainty, experiencer). Multiple columns can be assigned.",
    },
  },
};

// What most people would give a field that's the same for every row
export const USUAL_FIXED_VALUES: Record<string, string> = {
  encoding_concept_id: "32678", // UTF-8
};

// The type concepts of records from each role's tables
export const USUAL_TYPE_CONCEPTS: Record<NoteRole, string> = {
  note: "32831", // EHR note
  note_nlp: "32858", // NLP
};

export function isNoteRole(role: TableRole): role is NoteRole {
  return role === "note" || role === "note_nlp";
}

export function noteFieldMeta(
  role: TableRole,
  omopField: string,
  how?: FieldUseHow,
): { label: string; help: string } {
  const meta = isNoteRole(role) ? NOTE_FIELDS[role][omopField] : undefined;
  if (!meta) {
    return { label: omopField, help: "" };
  }
  if (how === "vocabulary" && meta.vocabulary) {
    return meta.vocabulary;
  }
  if (how === "values" && meta.values) {
    return meta.values;
  }
  return { label: meta.label, help: meta.help };
}

export function noteFieldLabel(
  role: TableRole,
  omopField: string,
  how?: FieldUseHow,
): string {
  return noteFieldMeta(role, omopField, how).label;
}
