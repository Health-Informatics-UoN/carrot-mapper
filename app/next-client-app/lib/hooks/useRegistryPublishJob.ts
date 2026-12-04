"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  getRegistryImportJob,
  getRegistryPublishVersions,
  getSssomUploadVersions,
  type PublishStatus,
  type RegistryPublishJob,
  type RegistryPublishVersions,
} from "@/api/registry";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import {
  IN_FLIGHT_STATUS_POLL_INTERVAL_MS,
  NEW_SET_VERSIONS,
} from "@/constants/mapping-registry";

const isInFlight = (job: RegistryPublishJob) =>
  job.status === "PENDING" || job.status === "RUNNING";

/**
 * Where mappings are published to the Registry from: a Scan Report, or an
 * uploaded SSSOM file, either as a new set or (with `seriesId`) as a new
 * version of a set that was uploaded.
 */
export type RegistryPublishTarget =
  | { type: "carrot-direct-publish"; scanReportId: string }
  | { type: "sssom-upload"; seriesId?: string };

/**
 * The target's latest version and the version each release type would
 * publish. A new set uploaded from an SSSOM file has none, so it needs no
 * request.
 */
export async function getPublishVersions(
  target: RegistryPublishTarget,
): Promise<
  | { ok: true; versions: RegistryPublishVersions }
  | { ok: false; message: string }
> {
  if (target.type === "carrot-direct-publish") {
    return getRegistryPublishVersions(target.scanReportId);
  }
  if (target.seriesId) return getSssomUploadVersions(target.seriesId);
  return { ok: true, versions: NEW_SET_VERSIONS };
}

/**
 * The target's latest import job: the in-flight one, else the one that
 * finished last. A Scan Report's or a set's comes from its publish versions;
 * a new set has no parent yet, so it's fetched by the tracked job's id.
 */
async function fetchLatestJob(
  target: RegistryPublishTarget,
  trackedJobId: string | null,
): Promise<RegistryPublishJob | null> {
  if (target.type === "carrot-direct-publish" || target.seriesId) {
    const result = await getPublishVersions(target);
    return result.ok ? result.versions.latest_job : null;
  }
  if (!trackedJobId) return null;
  const result = await getRegistryImportJob(trackedJobId);
  return result.ok ? result.job : null;
}

// Rebuilds a target from the primitives effects depend on.
const toTarget = (
  type: RegistryPublishTarget["type"],
  parentId: string | null,
): RegistryPublishTarget =>
  type === "carrot-direct-publish"
    ? { type, scanReportId: parentId ?? "" }
    : { type, seriesId: parentId ?? undefined };

// Whether a target's in-flight publish can be found without its job id.
const hasParent = (target: RegistryPublishTarget) =>
  target.type === "carrot-direct-publish" || !!target.seriesId;

/**
 * Tracks an in-flight publish to the Registry, from a Scan Report or an
 * uploaded SSSOM file.
 *
 * For a Scan Report or an existing set, picks up a publish that is already
 * in flight when the page loads (e.g. after a reload, or one started in another tab). Polls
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
  const parentId =
    target.type === "carrot-direct-publish"
      ? target.scanReportId
      : (target.seriesId ?? null);

  useEffect(() => {
    const current = toTarget(targetType, parentId);
    if (!hasParent(current)) return;
    let active = true;
    fetchLatestJob(current, null)
      .then((latest) => {
        if (active && latest && isInFlight(latest)) setJob(latest);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetType, parentId]);

  const jobId = job?.import_job_id;

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    const pollTarget = toTarget(targetType, parentId);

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
          // Re-render server data, e.g. a set's versions table, to show it.
          router.refresh();
        } else {
          toast.error(`Publishing version ${latest.set_version} failed.`, {
            description: "Check your notifications for details.",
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
  }, [jobId, targetType, parentId, router]);

  const track = useCallback(
    (queued: RegistryPublishJob, status: PublishStatus) => {
      requestedStatus.current = status;
      setJob(queued);
    },
    [],
  );

  return { job, track };
}
