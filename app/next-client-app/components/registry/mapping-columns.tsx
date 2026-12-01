import Link from "next/link";
import type { ColumnDef, HeaderContext } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import {
  conceptId,
  orDash,
  termLabel,
  vocabulary,
} from "@/lib/registry/format";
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
      id: "subject__label",
      accessorFn: (mapping) => termLabel(mapping.subject),
      header: sortableHeader("Source term", "subject__label"),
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
              aria-label={`View details for ${termLabel(row.original.subject)}, ${orDash(row.original.mapping_set.publisher)}`}
            >
              {termLabel(row.original.subject)}
            </Link>
          </Button>
        </div>
      ),
    },
    {
      id: "object__label",
      accessorFn: (mapping) =>
        mapping.object.label || mapping.object.canonical_iri,
      header: sortableHeader("Target concept", "object__label"),
    },
    {
      id: "object__canonical_iri",
      accessorFn: (mapping) => conceptId(mapping.object),
      header: sortableHeader("Concept ID", "object__canonical_iri"),
      cell: ({ getValue }) => (
        <span className="font-mono text-xs">{getValue<string>()}</span>
      ),
    },
    {
      id: "object__prefix",
      accessorFn: vocabulary,
      header: sortableHeader("Vocabulary", "object__prefix"),
    },
    {
      id: "mapping_set__publisher__username",
      accessorFn: (mapping) => orDash(mapping.mapping_set.publisher),
      header: sortableHeader(
        "Published by",
        "mapping_set__publisher__username",
      ),
    },
    {
      id: "mapping_set__title",
      accessorFn: (mapping) => mapping.mapping_set.title,
      header: sortableHeader("Mapping set", "mapping_set__title"),
      cell: ({ row }) => (
        <div className="max-w-52 whitespace-normal">
          {row.original.mapping_set.title}
          <span className="block text-xs text-muted-foreground">
            v{row.original.mapping_set.set_version}
          </span>
        </div>
      ),
    },
  ];

  if (!fromMappingSetId) return columns;
  // Every row of one set version shares these.
  const sharedBySet = new Set([
    "mapping_set__publisher__username",
    "mapping_set__title",
  ]);
  return columns.filter((column) => !sharedBySet.has(column.id ?? ""));
}
