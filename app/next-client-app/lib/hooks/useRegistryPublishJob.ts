"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  getInFlightSssomImports,
  getRegistryPublishVersions,
  getSssomImportJob,
  type PublishStatus,
  type RegistryPublishJob,
} from "@/api/registry";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import { IN_FLIGHT_STATUS_POLL_INTERVAL_MS } from "@/constants/mapping-registry";

const isInFlight = (job: RegistryPublishJob) =>
  job.status === "PENDING" || job.status === "RUNNING";

/**
 * Where mappings are published to the Registry from: a Scan Report, or an
 * uploaded SSSOM file. On an uploaded set's page, `setUri` is that set, so
 * only uploads of it are followed.
 */
export type RegistryPublishTarget =
  | { type: "carrot-direct-publish"; scanReportId: string }
  | { type: "sssom-upload"; setUri?: string };

/**
 * A tracked job as the API reports it now:
 * - `job`: loaded.
 * - `gone`: there's nothing to follow: no job, or the API refused it (signed
 *   out, no access, not found). Waiting won't change that, so stop tracking.
 * - `unavailable`: couldn't be loaded this time (network, server error); keep
 *   waiting.
 */
type JobLookup =
  | { kind: "job"; job: RegistryPublishJob }
  | { kind: "gone"; refused: boolean }
  | { kind: "unavailable" };

// Statuses that won't change by polling again.
const isRefusal = (status?: number) =>
  status === 401 || status === 403 || status === 404;

const failed = (status?: number): JobLookup =>
  isRefusal(status) ? { kind: "gone", refused: true } : { kind: "unavailable" };

// A Scan Report's latest publish job: the in-flight one, else the last.
async function scanReportLatestJob(scanReportId: string): Promise<JobLookup> {
  const result = await getRegistryPublishVersions(scanReportId);
  if (!result.ok) return failed(result.status);
  const latest = result.versions.latest_job;
  return latest
    ? { kind: "job", job: latest }
    : { kind: "gone", refused: false };
}

/**
 * The publish already in flight when a page loads (e.g. after a reload, or
 * one started in another tab). For uploads, the caller's newest in-flight
 * upload, of `setUri` when given.
 */
async function inFlightJob(
  target: RegistryPublishTarget,
): Promise<RegistryPublishJob | null> {
  if (target.type === "carrot-direct-publish") {
    const latest = await scanReportLatestJob(target.scanReportId);
    return latest.kind === "job" && isInFlight(latest.job) ? latest.job : null;
  }
  const uploads = await getInFlightSssomImports();
  return (
    uploads.find((job) => !target.setUri || job.set_uri === target.setUri) ??
    null
  );
}

// The tracked job as it is now.
async function currentJob(
  target: RegistryPublishTarget,
  jobId: string,
): Promise<JobLookup> {
  if (target.type === "carrot-direct-publish") {
    return scanReportLatestJob(target.scanReportId);
  }
  const result = await getSssomImportJob(jobId);
  return result.ok ? { kind: "job", job: result.job } : failed(result.status);
}

// Rebuilds a target from the primitives effects depend on.
const toTarget = (
  type: RegistryPublishTarget["type"],
  key: string | null,
): RegistryPublishTarget =>
  type === "carrot-direct-publish"
    ? { type, scanReportId: key ?? "" }
    : { type, setUri: key ?? undefined };

/**
 * Tracks an in-flight publish to the Registry, from a Scan Report or an
 * uploaded SSSOM file.
 *
 * Picks up a publish that is already in flight when the page loads (e.g.
 * after a reload, or one started in another tab). Polls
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

  // Primitive deps, so a new target object each render doesn't re-run effects.
  const targetType = target.type;
  const targetKey =
    target.type === "carrot-direct-publish"
      ? target.scanReportId
      : (target.setUri ?? null);

  useEffect(() => {
    let active = true;
    inFlightJob(toTarget(targetType, targetKey))
      .then((found) => {
        // Don't replace a job queued here while this was loading.
        if (active && found) setJob((tracked) => tracked ?? found);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetType, targetKey]);

  const jobId = job?.import_job_id;

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    const pollTarget = toTarget(targetType, targetKey);

    const poll = async () => {
      if (document.hidden) return;
      const lookup: JobLookup = await currentJob(pollTarget, jobId).catch(
        () => ({ kind: "unavailable" }) as const,
      );
      if (!active) return;
      // Keep waiting if the job couldn't be loaded this time.
      if (lookup.kind === "unavailable") return;
      // Stop if there is no job to follow, or the API won't show it.
      if (lookup.kind === "gone") {
        if (lookup.refused) {
          toast.warning("Could not follow the import's progress.", {
            description: "Check your notifications for its outcome.",
          });
        }
        setJob(null);
        return;
      }
      const latest = lookup.job;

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
          // Re-render server data, e.g. a set's versions table, to show it.
          router.refresh();
        } else {
          toast.error(`Publishing version ${latest.set_version} failed.`, {
            // An upload's reason is written for its submitter.
            description:
              latest.error_message || "Check your notifications for details.",
          });
        }
      }
      setJob(null);
    };

    const interval = setInterval(poll, IN_FLIGHT_STATUS_POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", poll);

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [jobId, targetType, targetKey, router]);

  const track = useCallback(
    (queued: RegistryPublishJob, status: PublishStatus) => {
      requestedStatus.current = status;
      setJob(queued);
    },
    [],
  );

  return { job, track };
}
