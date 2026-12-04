"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  getRegistryImportJob,
  getRegistryPublishVersions,
  type PublishStatus,
  type RegistryPublishJob,
} from "@/api/registry";
import { mappingSetVersionHref } from "@/lib/registry/urls";

const POLL_INTERVAL_MS = 5_000;

const isInFlight = (job: RegistryPublishJob) =>
  job.status === "PENDING" || job.status === "RUNNING";

/** Where mappings are published to the Registry from. */
export type RegistryPublishTarget =
  | { type: "carrot-direct-publish"; scanReportId: string }
  | { type: "sssom-upload" };

/**
 * The target's latest import job: the in-flight one, else the one that
 * finished last. A Scan Report's comes from its publish versions; an SSSOM
 * upload has no parent, so it's fetched by the id of the job being tracked.
 */
async function fetchLatestJob(
  target: RegistryPublishTarget,
  trackedJobId: string | null,
): Promise<RegistryPublishJob | null> {
  if (target.type === "carrot-direct-publish") {
    const result = await getRegistryPublishVersions(target.scanReportId);
    return result.ok ? result.versions.latest_job : null;
  }
  if (!trackedJobId) return null;
  const result = await getRegistryImportJob(trackedJobId);
  return result.ok ? result.job : null;
}

/**
 * Tracks an in-flight publish to the Registry, from a Scan Report or an
 * uploaded SSSOM file.
 *
 * For a Scan Report, picks up a publish that is already in flight when the
 * page loads (e.g. after a reload, or one started in another tab). Polls
 * while a publish is in flight, toasting its outcome once the import job
 * finishes.
 *
 * Returns the in-flight job (null when idle) and `track`, which starts
 * tracking a job the user has just queued, with the status they asked for.
 */
export function useRegistryPublishJob(target: RegistryPublishTarget) {
  const router = useRouter();
  const [job, setJob] = useState<RegistryPublishJob | null>(null);

  // The status asked for when the job was queued here; unknown for a job
  // picked up after a reload, as the API doesn't return it.
  const requestedStatus = useRef<PublishStatus | null>(null);

  // A primitive dep, so a new target object each render doesn't re-run
  // effects; null for an SSSOM upload.
  const scanReportId =
    target.type === "carrot-direct-publish" ? target.scanReportId : null;

  useEffect(() => {
    // Only a Scan Report's in-flight publish can be found without its job id.
    if (scanReportId === null) return;
    let active = true;
    fetchLatestJob({ type: "carrot-direct-publish", scanReportId }, null)
      .then((latest) => {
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
    const pollTarget: RegistryPublishTarget =
      scanReportId !== null
        ? { type: "carrot-direct-publish", scanReportId }
        : { type: "sssom-upload" };

    const poll = async () => {
      if (document.hidden) return;
      const latest = await fetchLatestJob(pollTarget, jobId).catch(() => null);
      // Keep waiting if the job couldn't be loaded this time.
      if (!active || !latest) return;

      if (isInFlight(latest)) {
        setJob(latest);
        return;
      }

      if (latest.import_job_id === jobId) {
        if (latest.status === "SUCCEEDED") {
          const { series, mapping_set: mappingSetId } = latest;
          const isDraft = requestedStatus.current === "DRAFT";
          toast.success(
            isDraft
              ? `Version ${latest.set_version} saved as a draft in the Registry.`
              : requestedStatus.current === "PUBLISHED"
                ? `Version ${latest.set_version} published to the Registry.`
                : `Version ${latest.set_version} added to the Registry.`,
            {
              description: isDraft
                ? "Review it, then publish it from its page in the Registry."
                : undefined,
              // Link to the new version once the import has created it.
              ...(series && mappingSetId
                ? {
                    duration: 10_000,
                    action: {
                      label: "View",
                      onClick: () =>
                        router.push(
                          mappingSetVersionHref(series, mappingSetId),
                        ),
                    },
                  }
                : {}),
            },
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
  }, [jobId, scanReportId, router]);

  const track = useCallback(
    (queued: RegistryPublishJob, status: PublishStatus) => {
      requestedStatus.current = status;
      setJob(queued);
    },
    [],
  );

  return { job, track };
}
