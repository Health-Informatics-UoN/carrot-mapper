"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import { ArrowRight, Settings } from "lucide-react";
import AddConceptV3 from "@/components/concepts/AddConceptV3";
import { ConceptDataFilter } from "@/components/concepts/ConceptDataFilter";
import { ConceptDataTableV3 } from "@/components/concepts/ConceptDataTableV3";
import { ConceptTagsV3 } from "@/components/concepts/ConceptTagsV3";
import { Tooltips } from "@/components/core/Tooltips";
import CopyButton from "@/components/core/CopyButton";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import { NOTE_ROLE_LABELS, noteFieldLabel } from "@/constants/note-fields";
import { ColumnUseMenu } from "./ColumnUseMenu";
import { EditButton } from "./EditButton";
import { FixedValues } from "./FixedValues";
import { PatientTermsCard } from "./PatientTermsCard";

type NoteRow = ScanReportFieldV3 & { use?: NoteTableColumn };

const SETTING_LABELS = { person_id: "Person ID", date_event: "Date Event" };

// The page of a note / note_nlp table: the usual list of its columns, with what
// each is used for. Only columns used for concepts can have them mapped.
export function NoteTableView({
  scanReportId,
  table,
  role,
  rows,
  count,
  defaultPageSize,
  fieldMappings,
  nlpSettings,
  vocabularies,
  canEdit,
}: {
  scanReportId: string;
  table: ScanReportTable;
  role: "note" | "note_nlp";
  rows: ScanReportFieldV3[];
  count: number;
  defaultPageSize: 10 | 20 | 30 | 40 | 50;
  fieldMappings: TableFieldMappings;
  nlpSettings: NlpSettings | null; // note_nlp tables only
  vocabularies: Vocabulary[];
  canEdit: boolean;
}) {
  const byId = new Map(
    fieldMappings.columns.map((column) => [column.id, column]),
  );

  const needed = fieldMappings.fields
    .filter((field) => field.required)
    .map((field) => noteFieldLabel(role, field.omop_field));
  // Required and not set: shown until they are, like any form's required fields
  const missing = [
    ...(table.person_id ? [] : [SETTING_LABELS.person_id]),
    ...(table.date_event ? [] : [SETTING_LABELS.date_event]),
    ...fieldMappings.fields
      .filter(
        (field) =>
          field.required &&
          !fieldMappings.mappings.some(
            (mapping) => mapping.omop_field === field.omop_field,
          ),
      )
      .map((field) => noteFieldLabel(role, field.omop_field)),
  ];
  const usedForHelp = `What each column holds. Every ${NOTE_ROLE_LABELS[role]} needs: ${needed.join(", ")}.`;

  const columns = (
    tableId: string,
    canEditTable: boolean,
    srId: string,
    dispatch: React.Dispatch<ConceptTableAction>,
  ): ColumnDef<NoteRow>[] => [
    {
      id: "Name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Field" sortName="name" />
      ),
      enableHiding: true,
      enableSorting: true,
      cell: ({ row }) => {
        const { id, name, use } = row.original;
        // A copied column's values have nothing to map, so they aren't linked
        const linked =
          use?.takes_concepts ||
          (use && !use.setting && !hasUses(use, fieldMappings));
        return (
          <div className="flex items-center gap-1">
            {linked ? (
              <Link
                href={`/scanreports/${srId}/tables/${tableId}/fields/${id}`}
              >
                <Button variant="link" className="font-bold">
                  {name}
                </Button>
              </Link>
            ) : (
              <span className="px-4 text-sm font-bold">{name}</span>
            )}
            <CopyButton textToCopy={name} />
          </div>
        );
      },
    },
    {
      id: "description",
      accessorKey: "description_column",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title="Description"
          sortName="description_column"
        />
      ),
      enableHiding: true,
      enableSorting: true,
      cell: ({ row }) => (
        <span className="text-gray-500 max-w-[200px] whitespace-pre-wrap text-pretty">
          {row.original.description_column}
        </span>
      ),
    },
    {
      id: "Data Type",
      accessorKey: "type_column",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title="Data Type"
          sortName="type_column"
        />
      ),
      enableHiding: true,
      enableSorting: true,
    },
    {
      id: "Used for",
      header: ({ column }) => (
        <div className="flex items-center">
          <DataTableColumnHeader column={column} title="Used for" />
          <Tooltips content={usedForHelp} />
        </div>
      ),
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => {
        const { use } = row.original;
        if (!use) {
          return null;
        }
        return (
          <div className="flex flex-col gap-1">
            {use.setting && (
              <span className="text-sm">{SETTING_LABELS[use.setting]}</span>
            )}
            {/* A table setting isn't usually used for anything else */}
            {(!use.setting || hasUses(use, fieldMappings)) && (
              <ColumnUseMenu
                scanReportId={srId}
                tableId={tableId}
                role={role}
                column={use}
                fieldMappings={fieldMappings}
                vocabularies={vocabularies}
                canEdit={canEditTable}
              />
            )}
            {nlpSettings?.exclusions
              .filter((exclusion) => exclusion.source_field === use.id)
              .map((exclusion) => (
                <span
                  key={exclusion.source_field}
                  className="text-xs text-muted-foreground"
                >
                  Terms left out when it&apos;s{" "}
                  {exclusion.excluded_values.join(", ")}
                </span>
              ))}
          </div>
        );
      },
    },
    {
      id: "Concepts",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Concepts" />
      ),
      enableHiding: true,
      enableSorting: false,
      cell: ({ row }) => {
        const { id, concepts, use } = row.original;
        if (!use) {
          return null;
        }
        const ownRecords = use.takes_concepts && use.map_to_concepts;
        return (
          <div className="flex flex-wrap items-center gap-2">
            {ownRecords && (
              <>
                <ConceptTagsV3
                  concepts={concepts ?? []}
                  scanReportId={srId}
                  tableId={tableId}
                  fieldId={id}
                  valueId={0}
                  dispatch={dispatch}
                />
                <AddConceptV3
                  rowId={id}
                  tableId={tableId}
                  contentType="scanreportfield"
                  disabled={!canEditTable}
                  scanReportId={srId}
                  fieldId={id}
                  dispatch={dispatch}
                />
              </>
            )}
            <ConceptStatus
              column={use}
              fieldMappings={fieldMappings}
              valuesPage={`/scanreports/${srId}/tables/${tableId}/fields/${id}`}
            />
          </div>
        );
      },
    },
    {
      id: "edit",
      header: "",
      cell: function EditCell({ row }) {
        const path = usePathname();
        return (
          <EditButton
            prePath={path}
            fieldID={row.original.id}
            type="field"
            permissions={canEditTable ? ["CanEdit"] : []}
          />
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="secondary">{NOTE_ROLE_LABELS[role]}</Badge>
        <p className="text-sm text-muted-foreground">
          {role === "note"
            ? "Each row is a note. Choose what each column is used for."
            : "Each row is a term found in a note. Choose what each column is used for."}
        </p>
        <Button asChild variant="secondary" className="ml-auto">
          <Link href={`/scanreports/${scanReportId}/tables/${table.id}/update`}>
            Configure Table
            <Settings className="size-4" />
          </Link>
        </Button>
      </div>
      {nlpSettings && (
        <PatientTermsCard
          scanReportId={scanReportId}
          tableId={table.id.toString()}
          columns={fieldMappings.columns}
          settings={nlpSettings}
          canEdit={canEdit}
        />
      )}
      <FixedValues
        scanReportId={scanReportId}
        tableId={table.id.toString()}
        role={role}
        fieldMappings={fieldMappings}
        canEdit={canEdit}
      />
      {missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="flex items-center text-muted-foreground">
            Required
            <Tooltips
              content={`Choose the column for each one under Used for.${role === "note_nlp" ? " If every row was processed on the same date, you can add Date processed as a fixed value." : ""} Person ID and Date Event are in Configure Table.`}
            />
          </span>
          {missing.map((name) => (
            <span key={name} className="font-medium">
              {name} <RequiredIndicator />
            </span>
          ))}
        </div>
      )}
      <ConceptDataTableV3<NoteRow>
        count={count}
        canEdit={canEdit}
        scanReportsData={rows.map((row) => ({ ...row, use: byId.get(row.id) }))}
        defaultPageSize={defaultPageSize}
        columns={columns}
        tableId={table.id.toString()}
        scanReportId={scanReportId}
        Filter={<ConceptDataFilter />}
      />
    </div>
  );
}

function hasUses(column: NoteTableColumn, fieldMappings: TableFieldMappings) {
  return (
    column.map_to_concepts ||
    fieldMappings.mappings.some((m) => m.source_field === column.id)
  );
}

// How far mapping a column's values has got, or that there's nothing to map
function ConceptStatus({
  column,
  fieldMappings,
  valuesPage,
}: {
  column: NoteTableColumn;
  fieldMappings: TableFieldMappings;
  valuesPage: string;
}) {
  const muted = "text-sm text-muted-foreground";
  if (!column.takes_concepts) {
    const copiedTo = fieldMappings.mappings.filter(
      (mapping) => mapping.source_field === column.id && !mapping.map_values,
    );
    const kept = column.values_mapped + column.field_concepts;
    return (
      <div className={muted}>
        {copiedTo.length > 0 && (
          <p>
            Copied to{" "}
            {copiedTo.map((mapping, index) => (
              <span key={mapping.omop_field}>
                {index > 0 && ", "}
                <code>{mapping.omop_field}</code>
              </span>
            ))}
          </p>
        )}
        {copiedTo.length === 0 && kept === 0 && <p>None needed</p>}
        {kept > 0 && (
          <p>
            {column.values_mapped > 0 &&
              `Concepts on ${column.values_mapped} value${column.values_mapped === 1 ? "" : "s"}`}
            {column.values_mapped > 0 && column.field_concepts > 0 && " and "}
            {column.field_concepts > 0 &&
              (column.values_mapped > 0
                ? "on the column itself"
                : "Concepts on the column itself")}
            , kept but not used
          </p>
        )}
      </div>
    );
  }

  const vocabulary = fieldMappings.mappings.find(
    (m) => m.source_field === column.id && m.vocabulary_id,
  )?.vocabulary_id;
  return (
    <>
      <span className={muted}>
        {vocabulary
          ? `${vocabulary} codes, looked up automatically` +
            (column.values_mapped
              ? `. ${column.values_mapped} mapped by hand instead`
              : "")
          : `${column.values_mapped} of ${column.values_total} value${column.values_total === 1 ? "" : "s"} mapped`}
      </span>
      <Button asChild variant={vocabulary ? "link" : "outline"} size="sm">
        <Link href={valuesPage}>
          {vocabulary ? "Map by hand" : "Map values"}
          {!vocabulary && <ArrowRight className="size-4" />}
        </Link>
      </Button>
    </>
  );
}
