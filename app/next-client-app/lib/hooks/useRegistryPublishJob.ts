"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  getRegistryPublishVersions,
  type RegistryPublishJob,
} from "@/api/registry";

const POLL_INTERVAL_MS = 5_000;

const isInFlight = (job: RegistryPublishJob) =>
  job.status === "PENDING" || job.status === "RUNNING";

/**
 * Tracks a Scan Report's in-flight publish to the Registry.
 *
 * Picks up a publish that is already in flight when the page loads (e.g.
 * after a reload, or one started in another tab), and polls while a publish
 * is in flight, toasting its outcome once the import job finishes.
 *
 * Returns the in-flight job (null when idle) and `track`, which starts
 * tracking a job the user has just queued.
 */
export function useRegistryPublishJob(scanReportId: string) {
  const [job, setJob] = useState<RegistryPublishJob | null>(null);

  useEffect(() => {
    let active = true;
    getRegistryPublishVersions(scanReportId)
      .then((result) => {
        const latest = result.ok ? result.versions.latest_job : null;
        if (active && latest && isInFlight(latest)) setJob(latest);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [scanReportId]);

  const jobId = job?.import_job_id;

  useEffect(() => {
    if (!jobId) return;
    let active = true;

    const poll = async () => {
      if (document.hidden) return;
      const result = await getRegistryPublishVersions(scanReportId).catch(
        () => null,
      );
      if (!active || !result?.ok) return;

      const latest = result.versions.latest_job;
      if (latest && isInFlight(latest)) {
        setJob(latest);
        return;
      }

      if (latest?.import_job_id === jobId) {
        if (latest.status === "SUCCEEDED") {
          toast.success(
            `Version ${latest.set_version} published to the Registry.`,
          );
        } else {
          toast.error(`Publishing version ${latest.set_version} failed.`, {
            description: "Check your notifications for details.",
          });
        }
      }
      setJob(null);
    };

    const interval = setInterval(poll, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", poll);

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [jobId, scanReportId]);

  return { job, track: setJob };
}
