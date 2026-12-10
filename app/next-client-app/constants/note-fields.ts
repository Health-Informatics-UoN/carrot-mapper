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
      help: "The text's character encoding, e.g. UTF-8.",
    },
    language_concept_id: {
      label: "Language",
      help: "The language the note is written in.",
    },
    note_event_id: {
      label: "Related event ID",
      help: "The record of the event the note is about (CDM v5.4).",
    },
    note_event_field_concept_id: {
      label: "Related event field",
      help: "The field that the related event IDs refer to (CDM v5.4).",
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
    term_exists: {
      label: "Term exists",
      help: "Whether the term is asserted (not negated, hypothetical…).",
    },
    term_temporal: {
      label: "Term timing",
      help: "When the term applies, e.g. past or present.",
    },
    term_modifiers: {
      label: "Term modifiers",
      help: "Other modifiers the NLP system found for the term.",
    },
  },
};

export function isNoteRole(role: TableRole): role is NoteRole {
  return role === "note" || role === "note_nlp";
}

export function noteFieldLabel(role: TableRole, omopField: string): string {
  return (
    (isNoteRole(role) && NOTE_FIELDS[role][omopField]?.label) || omopField
  );
}
