import Link from "next/link";
import type { ColumnDef, HeaderContext } from "@tanstack/react-table";
import { ChevronRight } from "lucide-react";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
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
              href={`/registry/mapping-sets/${row.original.id}`}
              onClick={() => rememberResultsUrl(RESULTS_URL_KEYS.mappingSets)}
              aria-label={`View details for ${row.original.title}, ${row.original.publisher}`}
            >
              {row.original.title}
            </Link>
          </Button>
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
