import Link from "next/link";
import { Tooltips } from "@/components/core/Tooltips";
import { Badge } from "@/components/ui/badge";
import { noteFieldLabel } from "@/constants/note-fields";

const SETTING_LABELS = { person_id: "Person ID", date_event: "Date Event" };

// On a column's values page, for note / note_nlp tables: what the column is used
// for, with what that means for its values in a tooltip
export function ColumnUseInfo({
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
  const labels = [
    ...(column.setting ? [SETTING_LABELS[column.setting]] : []),
    ...uses.map((use) =>
      noteFieldLabel(
        table.table_role,
        use.omop_field,
        use.vocabulary_id ? "vocabulary" : use.map_values ? "values" : "copy",
      ),
    ),
    ...(column.map_to_concepts ? ["Map to concepts"] : []),
  ];

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Used for</span>
      {labels.length ? (
        labels.map((label) => (
          <Badge key={label} variant="secondary">
            {label}
          </Badge>
        ))
      ) : (
        <span>nothing yet</span>
      )}
      <Tooltips content={help(column, uses)} side="right" />
      <Link
        className="underline underline-offset-4"
        href={`/scanreports/${scanReportId}/tables/${table.id}`}
      >
        Change
      </Link>
    </div>
  );
}

function help(column: NoteTableColumn, uses: TableFieldMapping[]): string {
  if (!column.takes_concepts) {
    return column.setting || uses.length
      ? "These values are copied as they are, so there's nothing to map here."
      : "To map these values to concepts, choose what the column is used for on the table's page.";
  }
  if (uses.some((use) => use.vocabulary_id)) {
    return "The concept for each code is looked up automatically. Map a value here to use a different concept.";
  }
  if (uses.some((use) => use.omop_field === "note_nlp_concept_id")) {
    return "Map each term to its concept. Conditions, measurements and other records are created from it.";
  }
  if (uses.some((use) => use.map_values)) {
    return "Map each value to the one concept that describes it.";
  }
  return "Map these values to concepts as on any other table, e.g. to create conditions.";
}
