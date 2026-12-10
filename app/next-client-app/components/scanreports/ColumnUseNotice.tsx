import Link from "next/link";
import { Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { noteFieldLabel } from "@/constants/note-fields";

// On a column's values page, for note / note_nlp tables: what the column is used
// for, and so what mapping its values does, or why they can't be mapped.
export function ColumnUseNotice({
  scanReportId,
  table,
  column,
  fieldMappings,
}: {
  scanReportId: string;
  table: ScanReportTable;
  column: NoteTableColumn;
  fieldMappings: TableFieldMappings;
}) {
  const uses = fieldMappings.mappings.filter(
    (mapping) => mapping.source_field === column.id,
  );
  const filled = uses.find((mapping) => mapping.map_values);
  const lookedUp = uses.find((mapping) => mapping.vocabulary_id);
  const record = table.table_role === "note" ? "note" : "note_nlp record";

  let title: string;
  let detail: string;
  if (column.takes_concepts && lookedUp) {
    title = `These ${lookedUp.vocabulary_id} codes are looked up for you`;
    detail =
      "Carrot Transform finds each code's concept, so there's nothing to map here. Any value you do map by hand uses your concept instead.";
  } else if (column.takes_concepts && filled?.omop_field === "note_nlp_concept_id") {
    title = "These values are the terms found in the notes";
    detail =
      "Map each value to its concept. Each gives a note_nlp record, and a record in its concept's domain, such as a condition.";
  } else if (column.takes_concepts && filled) {
    title = `These values give the ${noteFieldLabel(table.table_role, filled.omop_field).toLowerCase()} (${filled.omop_field})`;
    detail = `Map each value to the one concept it stands for. Each ${record} gets its value's concept, of any domain, and these concepts don't create records of their own. Values without a concept give 0 (no matching concept).`;
  } else if (column.takes_concepts) {
    title = "These values are mapped to concepts as on a standard table";
    detail =
      "Their concepts create records of their own, such as conditions. They aren't part of the note.";
  } else if (column.setting) {
    title = `This column is the table's ${column.setting === "person_id" ? "Person ID" : "Date Event"}`;
    detail = "Its values aren't mapped to concepts, so they're shown to read only.";
  } else if (uses.length) {
    title = `This column is copied to ${uses.map((use) => use.omop_field).join(", ")}`;
    detail = "Its values aren't mapped to concepts, so they're shown to read only.";
  } else {
    title = "This column isn't used";
    detail =
      "To map its values to concepts, first choose what it's used for on the table's page.";
  }

  return (
    <Alert className="mb-4">
      <Info className="h-4 w-4" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{detail}</p>
        <Link
          className="underline underline-offset-4"
          href={`/scanreports/${scanReportId}/tables/${table.id}`}
        >
          Change what it&apos;s used for
        </Link>
      </AlertDescription>
    </Alert>
  );
}
