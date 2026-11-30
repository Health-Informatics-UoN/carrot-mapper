import Link from "next/link";
import type { ColumnDef, HeaderContext } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import type { Mapping } from "@/types/mapping-registry";
import { rememberResultsUrl } from "./back-to-results-link";

/**
 * Columns for a table of mappings. Pass `fromMappingSetId` when the table
 * lists the mappings of one mapping set version: detail links then lead back
 * to that version, and the columns shared by every row are left out.
 */
export function getMappingColumns({
  fromMappingSetId,
}: { fromMappingSetId?: string } = {}): ColumnDef<Mapping>[] {
  const sortableHeader = (
    title: string,
    sortName: string,
  ): ColumnDef<Mapping>["header"] =>
    function SortableHeader({ column }: HeaderContext<Mapping, unknown>) {
      return (
        <DataTableColumnHeader
          column={column}
          title={title}
          sortName={sortName}
        />
      );
    };

  const columns: ColumnDef<Mapping>[] = [
    {
      accessorKey: "sourceTerm",
      header: sortableHeader("Source term", "sourceTerm"),
      cell: ({ row }) => (
        <div className="text-left">
          <Button asChild size="sm" variant="link">
            <Link
              href={
                fromMappingSetId
                  ? `/registry/mappings/${row.original.id}?fromMappingSet=${encodeURIComponent(fromMappingSetId)}`
                  : `/registry/mappings/${row.original.id}`
              }
              onClick={
                fromMappingSetId
                  ? undefined
                  : () => rememberResultsUrl(RESULTS_URL_KEYS.mappings)
              }
              aria-label={`View details for ${row.original.sourceTerm}, ${row.original.publisher}`}
            >
              {row.original.sourceTerm}
            </Link>
          </Button>
        </div>
      ),
    },
    {
      accessorKey: "targetConcept",
      header: sortableHeader("Target concept", "targetConcept"),
    },
    {
      accessorKey: "conceptId",
      header: sortableHeader("Concept ID", "conceptId"),
      cell: ({ row }) => (
        <span className="font-mono text-xs">{row.original.conceptId}</span>
      ),
    },
    {
      accessorKey: "vocabulary",
      header: sortableHeader("Vocabulary", "vocabulary"),
    },
    {
      accessorKey: "publisher",
      header: sortableHeader("Published by", "publisher"),
    },
    {
      accessorKey: "mappingSet",
      header: sortableHeader("Mapping set", "mappingSet"),
      cell: ({ row }) => (
        <div className="max-w-52 whitespace-normal">
          {row.original.mappingSet}
          <span className="block text-xs text-muted-foreground">
            v{row.original.mappingSetVersion}
          </span>
        </div>
      ),
    },
  ];

  if (!fromMappingSetId) return columns;
  const sharedBySet = new Set(["publisher", "mappingSet"]);
  return columns.filter(
    (column) =>
      !("accessorKey" in column && sharedBySet.has(String(column.accessorKey))),
  );
}
