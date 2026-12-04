import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime, orDash } from "@/lib/registry/format";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import type { MappingSet } from "@/types/mapping-registry";

export function getMappingSetVersionColumns(
  latestVersionId?: string,
): ColumnDef<MappingSet>[] {
  return [
    {
      accessorKey: "set_version",
      header: "Version",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="link" className="px-0">
            <Link
              href={mappingSetVersionHref(row.original.series, row.original.id)}
              aria-label={`View version ${row.original.set_version} of ${row.original.title}`}
            >
              v{row.original.set_version}
            </Link>
          </Button>
          {row.original.id === latestVersionId && (
            <Badge variant="secondary">Latest</Badge>
          )}
          {row.original.status !== "PUBLISHED" && (
            <Badge variant="outline">{row.original.status}</Badge>
          )}
        </div>
      ),
    },
    {
      id: "published_at",
      accessorFn: (set) => formatDateTime(set.published_at),
      header: "Published on",
    },
    {
      id: "license",
      accessorFn: (set) => orDash(set.license),
      header: "License",
    },
    {
      id: "mapping_count",
      header: () => (
        <span className="flex items-center justify-center">Mappings</span>
      ),
      cell: ({ row }) => (
        <span className="flex items-center justify-center tabular-nums">
          {row.original.mapping_count}
        </span>
      ),
    },
  ];
}
