"use client";

import { useState } from "react";
import type { ComponentProps, JSX } from "react";
import { VisibilityState } from "@tanstack/react-table";

import { getScanReportUploadStatuses } from "@/api/scanreports";
import { columns } from "@/app/(protected)/scanreports/columns";
import { DataTable } from "@/components/data-table";
import { isUploading, toastUploadOutcome } from "@/lib/job-status";
import { usePollWhile } from "@/lib/hooks/usePollWhile";

/**
 * The Scan Reports list, following any uploads still in progress: polls
 * just their statuses and updates those rows in place as each one ends
 * (turning its icon green or red and enabling its mapping status), with a
 * toast for each.
 */
export function ScanReportsListTable({
  scanReports,
  count,
  Filter,
  defaultPageSize,
  initialColumnVisibility,
}: {
  scanReports: ScanReport[];
  count: number;
  Filter: JSX.Element;
  defaultPageSize: ComponentProps<typeof DataTable>["defaultPageSize"];
  initialColumnVisibility: VisibilityState;
}) {
  const [rows, setRows] = useState(scanReports);
  // A fresh server render (new page, filter, etc.) replaces the rows.
  const [prevScanReports, setPrevScanReports] = useState(scanReports);
  if (scanReports !== prevScanReports) {
    setPrevScanReports(scanReports);
    setRows(scanReports);
  }

  const uploading = rows.filter((row) => isUploading(row.upload_status));

  usePollWhile(uploading.length > 0, async () => {
    const latest = await getScanReportUploadStatuses(
      uploading.map((row) => row.id),
    );
    const finished = new Map(
      latest
        .filter((status) => !isUploading(status.upload_status))
        .map((status) => [status.id, status]),
    );
    if (finished.size === 0) return;

    setRows((current) =>
      current.map((row) => {
        const status = finished.get(row.id);
        return status ? { ...row, ...status } : row;
      }),
    );
    for (const row of uploading) {
      const status = finished.get(row.id);
      if (status) toastUploadOutcome(row.dataset, status);
    }
  });

  return (
    <DataTable
      columns={columns}
      data={rows}
      count={count}
      Filter={Filter}
      defaultPageSize={defaultPageSize}
      initialColumnVisibility={initialColumnVisibility}
    />
  );
}
