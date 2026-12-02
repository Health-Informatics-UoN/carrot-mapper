"use client";

import { useMemo } from "react";
import { DataTable } from "@/components/data-table";
import type { Mapping } from "@/types/mapping-registry";
import { getMappingColumns } from "./mapping-columns";

/** One page of the mappings in a mapping set version; paging is in the URL. */
export function MappingSetMappingsTable({
  mappingSetId,
  mappings,
  total,
}: {
  mappingSetId: string;
  mappings: Mapping[];
  total: number;
}) {
  const columns = useMemo(
    () => getMappingColumns({ fromMappingSetId: mappingSetId }),
    [mappingSetId],
  );

  return (
    <DataTable
      columns={columns}
      data={mappings}
      count={total}
      paginated
      viewColumns={false}
      emptyIcon="library"
      emptyTitle="No mappings"
      emptyDescription="This version has no mappings."
    />
  );
}
