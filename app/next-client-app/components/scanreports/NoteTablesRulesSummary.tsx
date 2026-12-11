import Link from "next/link";
import { TableProperties } from "lucide-react";
import { Tooltips } from "@/components/core/Tooltips";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const ROLE_LABELS: Record<NoteTableSummary["table_role"], string> = {
  note: "Notes → note",
  note_nlp: "NLP terms → note_nlp",
};

// How one field of a note / note_nlp record is filled, in words
function describe(mapping: TableFieldMapping): string {
  if (mapping.vocabulary_id) {
    return `${mapping.vocabulary_id} codes in ${mapping.source_field_name}`;
  }
  if (mapping.map_values) {
    return `concepts mapped to the values of ${mapping.source_field_name}`;
  }
  if (mapping.source_field_name) {
    return mapping.source_field_name;
  }
  const name = mapping.concept_name ? ` (${mapping.concept_name})` : "";
  return `always ${mapping.constant_value}${name}`;
}

// On the rules page: the note and note_nlp tables, whose records are built from
// table settings rather than from the mapping rules listed below them.
export function NoteTablesRulesSummary({
  scanReportId,
  tables,
}: {
  scanReportId: string;
  tables: NoteTableSummary[];
}) {
  if (tables.length === 0) {
    return null;
  }
  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex items-center">
          <CardTitle className="text-xl">Note tables</CardTitle>
          <Tooltips
            content="How each OMOP field is filled from your note tables. To include notes in a download, choose Mapping JSON V2."
            side="right"
          />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {tables.map((table) => (
          <section key={table.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold">{table.name}</h4>
              <Badge variant="outline">{ROLE_LABELS[table.table_role]}</Badge>
              <Link
                href={`/scanreports/${scanReportId}/tables/${table.id}`}
                className="ml-auto"
              >
                <Button variant="outline" size="sm">
                  <TableProperties className="h-4 w-4" />
                  Open table
                </Button>
              </Link>
            </div>
            {table.mappings.length > 0 && (
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                {table.mappings.map((mapping) => (
                  <div
                    key={`${mapping.omop_field}-${mapping.source_field}`}
                    className="contents"
                  >
                    <dt className="font-mono">{mapping.omop_field}</dt>
                    <dd className="text-muted-foreground">
                      {describe(mapping)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        ))}
      </CardContent>
    </Card>
  );
}
