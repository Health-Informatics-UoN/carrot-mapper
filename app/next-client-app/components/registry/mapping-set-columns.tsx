import Link from "next/link";
import type { ColumnDef, HeaderContext } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import { mappingSetHref, mappingSetVersionHref } from "@/lib/registry/urls";
import type { MappingSetSummary } from "@/types/mapping-registry";
import { rememberResultsUrl } from "./back-to-results-link";

export function getMappingSetColumns(): ColumnDef<MappingSetSummary>[] {
  const sortableHeader = (
    title: string,
    sortName: string,
  ): ColumnDef<MappingSetSummary>["header"] =>
    function SortableHeader({
      column,
    }: HeaderContext<MappingSetSummary, unknown>) {
      return (
        <DataTableColumnHeader
          column={column}
          title={title}
          sortName={sortName}
        />
      );
    };

  return [
    {
      accessorKey: "title",
      header: sortableHeader("Mapping set", "title"),
      cell: ({ row }) => (
        <div>
          <Button asChild size="sm" variant="link">
            <Link
              href={mappingSetHref(row.original.seriesId)}
              onClick={() => rememberResultsUrl(RESULTS_URL_KEYS.mappingSets)}
              aria-label={`View all versions of ${row.original.title}, ${row.original.publisher}`}
            >
              {row.original.title}
            </Link>
          </Button>
          <Link
            href={mappingSetVersionHref(row.original.seriesId, row.original.id)}
            onClick={() => rememberResultsUrl(RESULTS_URL_KEYS.mappingSets)}
            aria-label={`View version ${row.original.version} of ${row.original.title}`}
            className="block px-3 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Latest: v{row.original.version}
          </Link>
        </div>
      ),
    },
    {
      accessorKey: "license",
      header: sortableHeader("License", "license"),
    },
    {
      accessorKey: "publisher",
      header: sortableHeader("Published by", "publisher"),
    },
    {
      accessorKey: "publishedAt",
      header: sortableHeader("Published at", "publishedAt"),
    },
    {
      accessorKey: "versionCount",
      header: () => (
        <span className="flex items-center justify-center text-center">
          Versions
        </span>
      ),
      cell: ({ row }) => (
        <span className="tabular-nums flex items-center justify-center">
          {row.original.versionCount}
        </span>
      ),
    },
    {
      id: "mappingCount",
      header: () => (
        <span className="flex items-center justify-center text-center">
          Mappings count
        </span>
      ),
      enableSorting: false,
      cell: ({ row }) => (
        <span className="tabular-nums flex items-center justify-center">
          {row.original.mappings.length}
        </span>
      ),
    },
  ];
}
