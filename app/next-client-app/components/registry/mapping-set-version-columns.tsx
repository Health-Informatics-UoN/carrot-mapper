import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import type { MappingSet } from "@/types/mapping-registry";

export function getMappingSetVersionColumns(
  latestVersionId?: string,
): ColumnDef<MappingSet>[] {
  return [
    {
      accessorKey: "version",
      header: "Version",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="link" className="px-0">
            <Link
              href={mappingSetVersionHref(
                row.original.seriesId,
                row.original.id,
              )}
              aria-label={`View version ${row.original.version} of ${row.original.title}`}
            >
              v{row.original.version}
            </Link>
          </Button>
          {row.original.id === latestVersionId && (
            <Badge variant="secondary">Latest</Badge>
          )}
        </div>
      ),
    },
    {
      accessorKey: "publishedAt",
      header: "Published on",
    },
    {
      accessorKey: "license",
      header: "License",
    },
    {
      id: "mappingCount",
      header: () => (
        <span className="flex items-center justify-center">Mappings</span>
      ),
      cell: ({ row }) => (
        <span className="flex items-center justify-center tabular-nums">
          {row.original.mappings.length}
        </span>
      ),
    },
  ];
}
