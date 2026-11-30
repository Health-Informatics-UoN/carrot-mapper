"use client";

import { useMemo } from "react";
import { DataTable } from "@/components/data-table";
import type { MappingSet } from "@/types/mapping-registry";
import { getMappingSetVersionColumns } from "./mapping-set-version-columns";

// Versions are listed newest first, so the first one is the latest.
export function MappingSetVersionsTable({
  versions,
}: {
  versions: MappingSet[];
}) {
  const latestVersionId = versions[0]?.id;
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
