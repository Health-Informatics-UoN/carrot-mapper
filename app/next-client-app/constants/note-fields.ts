// The OMOP fields a note / note_nlp table's columns can be used for, in plain
// words. Which of them a column can fill, and how, comes from the API.
type NoteRole = "note" | "note_nlp";

export const NOTE_ROLE_LABELS: Record<NoteRole, string> = {
  note: "Note table",
  note_nlp: "Note NLP table",
};

export const NOTE_FIELDS: Record<
  NoteRole,
  Record<string, { label: string; help: string }>
> = {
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
      help: "The key of the note each term was found in, as in the note table.",
    },
    note_nlp_concept_id: {
      label: "Term code",
      help: "Gives each term's concept, and the records derived from it.",
    },
    lexical_variant: {
      label: "Term text",
      help: "The term as it's written in the note.",
    },
    nlp_datetime: {
      label: "Date processed",
      help: "When the NLP system ran. Not the note's date, which is Date Event.",
    },
    snippet: {
      label: "Surrounding text",
      help: "The text around the term.",
    },
    offset: {
      label: "Position in the note",
      help: "Where the term starts in the note.",
    },
    nlp_system: {
      label: "NLP system",
      help: "The system and version that found the term.",
    },
    section_concept_id: {
      label: "Section of the note",
      help: "The section the term was found in.",
    },
    term_temporal: {
      label: "Term timing",
      help: "When the term applies, e.g. past or present.",
    },
    term_modifiers: {
      label: "Term modifiers",
      help: "What else the NLP system found about the term, e.g. negation or certainty. Can come from several columns.",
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

export function noteFieldLabel(role: TableRole, omopField: string): string {
  return (isNoteRole(role) && NOTE_FIELDS[role][omopField]?.label) || omopField;
}
