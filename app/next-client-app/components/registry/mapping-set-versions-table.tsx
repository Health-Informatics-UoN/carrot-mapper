"use client";

import { useMemo } from "react";
import { DataTable } from "@/components/data-table";
import type { MappingSet } from "@/types/mapping-registry";
import { getMappingSetVersionColumns } from "./mapping-set-version-columns";

export function MappingSetVersionsTable({
  versions,
  latestVersionId,
}: {
  versions: MappingSet[];
  /** The latest PUBLISHED version; drafts can sort above it. */
  latestVersionId?: string;
}) {
  const columns = useMemo(
    () => getMappingSetVersionColumns(latestVersionId),
    [latestVersionId],
  );

  return (
    <DataTable
      columns={columns}
      data={versions}
      count={versions.length}
      paginated={false}
      viewColumns={false}
      emptyIcon="library"
      emptyTitle="No versions"
      emptyDescription="No versions of this mapping set have been published."
    />
  );
}
