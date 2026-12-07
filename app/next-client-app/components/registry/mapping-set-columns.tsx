import Link from "next/link";
import type { ColumnDef, HeaderContext } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import { formatDateTime, orDash } from "@/lib/registry/format";
import { mappingSetHref, mappingSetVersionHref } from "@/lib/registry/urls";
import type { MappingSet } from "@/types/mapping-registry";
import { rememberResultsUrl } from "./back-to-results-link";

export function getMappingSetColumns(): ColumnDef<MappingSet>[] {
  const sortableHeader = (
    title: string,
    sortName: string,
  ): ColumnDef<MappingSet>["header"] =>
    function SortableHeader({ column }: HeaderContext<MappingSet, unknown>) {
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
              href={mappingSetHref(row.original.series)}
              onClick={() => rememberResultsUrl(RESULTS_URL_KEYS.mappingSets)}
              aria-label={`View all versions of ${row.original.title}, ${orDash(row.original.publisher)}`}
            >
              {row.original.title}
            </Link>
          </Button>
          <Link
            href={mappingSetVersionHref(row.original.series, row.original.id)}
            onClick={() => rememberResultsUrl(RESULTS_URL_KEYS.mappingSets)}
            aria-label={`View version ${row.original.set_version} of ${row.original.title}`}
            className="block px-3 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Latest: v{row.original.set_version}
          </Link>
          {/* Only listed when showing the caller's own sets. */}
          {row.original.status !== "PUBLISHED" && (
            <Badge variant="outline" className="mx-3 mt-1">
              {row.original.status}
            </Badge>
          )}
        </div>
      ),
    },
    {
      id: "license_id",
      accessorFn: (set) => orDash(set.license),
      header: sortableHeader("License", "license_id"),
    },
    {
      id: "publisher__username",
      accessorFn: (set) => orDash(set.publisher),
      header: sortableHeader("Published by", "publisher__username"),
    },
    {
      id: "published_at",
      accessorFn: (set) => formatDateTime(set.published_at),
      header: sortableHeader("Published at", "published_at"),
    },
    {
      id: "version_count",
      accessorFn: (set) => set.version_count ?? 1,
      header: () => (
        <span className="flex items-center justify-center text-center">
          Versions
        </span>
      ),
      cell: ({ row }) => (
        <span className="tabular-nums flex items-center justify-center">
          {row.original.version_count ?? 1}
        </span>
      ),
    },
    {
      id: "mapping_count",
      header: () => (
        <span className="flex items-center justify-center text-center">
          Mappings count
        </span>
      ),
      enableSorting: false,
      cell: ({ row }) => (
        <span className="tabular-nums flex items-center justify-center">
          {row.original.mapping_count}
        </span>
      ),
    },
  ];
}
