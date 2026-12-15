"use client";
import { ColumnDef } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { ConceptTagsV3 } from "@/components/concepts/ConceptTagsV3";
import { Dispatch, Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import CopyButton from "@/components/core/CopyButton";
import AddConceptV3 from "@/components/concepts/AddConceptV3";
import { AISuggestionsButton } from "@/components/recommendations/ai-suggesions-button";
import { StoredRecommendationsButton } from "@/components/recommendations/stored-recommendations-button";
import { ConceptColorLegend } from "@/components/concepts/ConceptColorLegend";
import {
  enableAIRecommendation,
  enableStoredRecommendation,
} from "@/constants";

export const columns = (
  tableId: string,
  canEdit: boolean,
  scanReportId: string,
  dispatch: Dispatch<ConceptTableAction>,
): ColumnDef<ScanReportValueV3>[] => {
  const baseColumns: ColumnDef<ScanReportValueV3>[] = [
    {
      id: "Value",
      accessorKey: "value",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Value" sortName="value" />
      ),
      enableHiding: true,
      enableSorting: true,
      cell: ({ row }) => {
        const { value, id, mapping_recommendations } = row.original;

        return (
          <div className="flex items-center gap-1">
            <a
              className="font-bold underline underline-offset-2"
              href={`https://athena.ohdsi.org/search-terms/terms?query=${value}`}
              target="_blank"
            >
              {value}
            </a>
            <CopyButton textToCopy={value} />
            {enableAIRecommendation === "true" && (
              <AISuggestionsButton
                value={value}
                tableId={tableId}
                rowId={id}
                contentType="scanreportvalue"
                iconOnly
              />
            )}
            {enableStoredRecommendation === "true" && (
              <StoredRecommendationsButton
                value={value}
                tableId={tableId}
                rowId={id}
                contentType="scanreportvalue"
                scanReportId={scanReportId}
                fieldId={row.original.scan_report_field}
                mappingRecommendations={mapping_recommendations}
                iconOnly
              />
            )}
          </div>
        );
      },
    },
    {
      id: "Value Description",
      accessorKey: "value_description",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title="Value Description"
          sortName="value_description"
        />
      ),
      enableHiding: true,
      enableSorting: true,
      cell: ({ row }) => {
        const { value_description } = row.original;
        return (
          <span className="max-w-[200px] whitespace-pre-wrap text-pretty">
            {value_description}
          </span>
        );
      },
    },
    {
      id: "Frequency",
      accessorKey: "frequency",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title="Frequency"
          sortName="frequency"
        />
      ),
      enableHiding: true,
      enableSorting: true,
      cell: ({ row }) => {
        const { frequency } = row.original;
        return <span className="tabular-nums">{frequency}</span>;
      },
    },
    {
      id: "Concepts",
      header: ({ column }) => (
        <div className="flex items-center">
          <DataTableColumnHeader column={column} title="Concepts" />
          <ConceptColorLegend />
        </div>
      ),
      enableHiding: true,
      enableSorting: false,
      cell: ({ row }) => {
        const { concepts } = row.original;
        return (
          <Suspense fallback={<Skeleton className="h-5 w-[250px]" />}>
            <ConceptTagsV3
              concepts={concepts}
              scanReportId={scanReportId}
              tableId={tableId}
              fieldId={row.original.scan_report_field}
              valueId={row.original.id}
              dispatch={dispatch}
            />
          </Suspense>
        );
      },
    },
    {
      id: "Add Concept",
      header: "",
      cell: ({ row }) => {
        const { id } = row.original;

        return (
          <AddConceptV3
            rowId={id}
            tableId={tableId}
            contentType="scanreportvalue"
            disabled={!canEdit}
            scanReportId={scanReportId}
            fieldId={row.original.scan_report_field}
            dispatch={dispatch}
          />
        );
      },
    },
  ];

  return baseColumns;
};

// For a column whose values can't be mapped (on note and note_nlp tables): the
// values as plain text. No links or suggestions either, as those send the value
// to other services and it may be a note's text.
export const readOnlyColumns = (
  ...args: Parameters<typeof columns>
): ColumnDef<ScanReportValueV3>[] =>
  columns(...args)
    .filter(({ id }) => id !== "Concepts" && id !== "Add Concept")
    .map((column) =>
      column.id === "Value"
        ? {
            ...column,
            cell: ({ row }) => (
              <div className="flex items-center gap-1">
                <span className="max-w-3xl whitespace-pre-wrap">
                  {row.original.value}
                </span>
                <CopyButton textToCopy={row.original.value} />
              </div>
            ),
          }
        : column,
    );
