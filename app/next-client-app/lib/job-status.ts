import { toast } from "sonner";

import { DivideJobs, FindGeneralStatus } from "@/components/jobs/JobUtils";

// Helpers for following background jobs from the browser: deciding whether
// one is still running, and telling the user how it ended.

/**
 * Whether a Scan Report is still uploading. A report with no status yet is
 * shown as uploading, so it is followed as one too.
 */
export const isUploading = (status?: { value: string }) =>
  !status || status.value === "IN_PROGRESS";

/** Toasts how a Scan Report's upload ended. */
export function toastUploadOutcome(
  dataset: string,
  { upload_status, upload_status_details }: ScanReportUploadStatus,
) {
  if (upload_status?.value === "COMPLETE") {
    toast.success(`Scan Report "${dataset}" has finished uploading.`);
  } else {
    toast.error(`Scan Report "${dataset}" failed to upload.`, {
      description: upload_status_details || undefined,
    });
  }
}

/** The jobs of a table's latest auto-mapping run, if it has had one. */
export const latestTableRun = (jobs: Job[], tableId: number) =>
  DivideJobs(jobs.filter((job) => job.scan_report_table === tableId))[0];

/**
 * Where a table's latest auto-mapping run is up to.
 *
 * A run's later stages have no status until they start, so there can be a
 * moment between stages where none is in progress. That still counts as
 * running, unless a stage failed (later stages then never start).
 */
export function tableRunState(
  run: Job[] | undefined,
): "none" | "running" | "complete" | "failed" {
  if (!run) return "none";
  const has = (value: string) => run.some((job) => job.status?.value === value);
  if (has("IN_PROGRESS")) return "running";
  if (has("FAILED")) return "failed";
  if (run.every((job) => job.status?.value === "COMPLETE")) return "complete";
  return "running";
}

/** Ids of the tables whose latest run shows as in progress. */
export const tablesShownRunning = (jobs: Job[], tableIds: number[]) =>
  tableIds.filter((tableId) => {
    const run = latestTableRun(jobs, tableId);
    return run !== undefined && FindGeneralStatus(run) === "IN_PROGRESS";
  });
