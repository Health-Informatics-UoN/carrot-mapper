"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  getRegistryPublishVersions,
  type PublishStatus,
  type RegistryPublishJob,
} from "@/api/registry";
import { mappingSetVersionHref } from "@/lib/registry/urls";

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
 * tracking a job the user has just queued, with the status they asked for.
 */
export function useRegistryPublishJob(scanReportId: string) {
  const router = useRouter();
  const [job, setJob] = useState<RegistryPublishJob | null>(null);

  // The status asked for when the job was queued here; unknown for a job
  // picked up after a reload, as the API doesn't return it.
  const requestedStatus = useRef<PublishStatus | null>(null);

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
