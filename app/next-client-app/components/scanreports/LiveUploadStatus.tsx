"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { getScanReportUploadStatuses } from "@/api/scanreports";
import { StatusIcon } from "@/components/core/StatusIcon";
import { UploadStatusOptions } from "@/constants/scanReportStatus";
import { isUploading, toastUploadOutcome } from "@/lib/job-status";
import { usePollWhile } from "@/lib/hooks/usePollWhile";

/**
 * A Scan Report's upload status icon that follows an upload in progress:
 * polls just the status until the upload ends, then toasts the outcome and
 * refreshes the page once, so what the upload made (its tables, the mapping
 * status picker) appears.
 *
 * Seeded from the server; key it on the server's status so a fresher one
 * replaces this state.
 */
export function LiveUploadStatus({
  initial,
  dataset,
}: {
  initial: ScanReportUploadStatus;
  dataset: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);

  usePollWhile(isUploading(status.upload_status), async () => {
    const [latest] = await getScanReportUploadStatuses([status.id]);
    if (!latest || isUploading(latest.upload_status)) return;
    setStatus(latest);
    toastUploadOutcome(dataset, latest);
    router.refresh();
  });

  return (
    <StatusIcon
      statusOptions={UploadStatusOptions}
      status={status.upload_status || { value: "IN_PROGRESS" }}
      statusDetails={status.upload_status_details}
    />
  );
}
