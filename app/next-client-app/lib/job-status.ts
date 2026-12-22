import { toast } from "sonner";

import { DivideJobs, FindGeneralStatus } from "@/components/jobs/JobUtils";
import { JOB_STATUS_POLL_GIVE_UP_MS } from "@/constants/polling";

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

/**
 * Ids of the tables whose latest run is worth following when the page
 * loads: runs with a stage in progress, and runs between two stages
 * (see tableRunState) whose jobs changed within the polling give-up time.
 *
 * Airflow gives every stage a status (complete, or failed through the DAG's
 * failure callback), so a live run is never stuck between stages for long.
 * An old run that is, e.g. because Airflow was stopped mid-run, is left
 * alone rather than polled on every visit.
 */
export const tablesToFollow = (
  jobs: Job[],
  tableIds: number[],
  now = Date.now(),
) =>
  tableIds.filter((tableId) => {
    const run = latestTableRun(jobs, tableId);
    if (tableRunState(run) !== "running") return false;
    if (FindGeneralStatus(run!) === "IN_PROGRESS") return true;
    const lastChanged = Math.max(
      ...run!.map((job) => new Date(job.updated_at).getTime()),
    );
    return now - lastChanged < JOB_STATUS_POLL_GIVE_UP_MS;
  });
