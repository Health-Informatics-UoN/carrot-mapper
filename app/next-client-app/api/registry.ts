"use server";

import request from "@/lib/api/request";
import { ApiError } from "@/lib/api/error";
import type {
  ImportJobStatus,
  MappingSetDetail,
} from "@/types/mapping-registry";
/* ---- Interfaces ---- */

export type ReleaseType = "major" | "minor" | "patch";

// The status a publish leaves the new version in once its import succeeds.
export type PublishStatus = "PUBLISHED" | "DRAFT";

export interface PublishToRegistryPayload {
  title: string;
  description: string;
  release_type: ReleaseType;
  include_author_orcid_ids: boolean;
  license: string;
  status: PublishStatus;
  // Must be true: the publisher accepts the Registry Terms.
  accept_terms: boolean;
  terms_version: string;
}

export interface RegistryPublishJob {
  import_job_id: string;
  status: ImportJobStatus;
  set_version: string;
  // The version the import loaded; null until it exists, absent when queued.
  series?: string | null;
  mapping_set?: string | null;
}

export interface RegistryPublishVersions {
  series_id: string | null;
  latest_version: string | null;
  next_versions: Record<ReleaseType, string>;
  // The in-flight publish, else the one that finished last.
  latest_job: RegistryPublishJob | null;
}

/* ---- API Functions ---- */

const publishUrl = (scanReportId: string) =>
  `v2/registry/scanreports/${encodeURIComponent(scanReportId)}/registry-publish/`;

export async function getRegistryPublishVersions(
  scanReportId: string,
): Promise<
  | { ok: true; versions: RegistryPublishVersions }
  | { ok: false; message: string }
> {
  try {
    const versions = await request<RegistryPublishVersions>(
      publishUrl(scanReportId),
      {
        cache: "no-store",
      },
    );
    return { ok: true, versions };
  } catch (error) {
    if (error instanceof ApiError && error.message !== "An error occurred") {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: "Could not load the mapping set's versions." };
  }
}

export async function publishScanReportToRegistry(
  scanReportId: string,
  payload: PublishToRegistryPayload,
): Promise<
  { ok: true; job: RegistryPublishJob } | { ok: false; message: string }
> {
  try {
    const job = await request<RegistryPublishJob>(publishUrl(scanReportId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { ok: true, job };
  } catch (error) {
    if (error instanceof ApiError && error.message !== "An error occurred") {
      return { ok: false, message: error.message };
    }
    return {
      ok: false,
      message: "Could not start publication. Please try again.",
    };
  }
}

/* ---- Mapping set version lifecycle ---- */

type LifecycleResult =
  { ok: true; mappingSet: MappingSetDetail } | { ok: false; message: string };

const versionUrl = (seriesId: string, versionId: string, action: string) =>
  `v2/registry/mapping-sets/${encodeURIComponent(seriesId)}/versions/${encodeURIComponent(versionId)}/${action}/`;

async function changeVersionStatus(
  url: string,
  body: object | undefined,
  fallback: string,
): Promise<LifecycleResult> {
  try {
    const mappingSet = await request<MappingSetDetail>(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: true, mappingSet };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401 || error.status === 403) {
        return {
          ok: false,
          message: "You don't have permission to change this mapping set.",
        };
      }
      if (error.status === 404) {
        return {
          ok: false,
          message: "This mapping set version was not found.",
        };
      }
      if (error.message !== "An error occurred") {
        return { ok: false, message: error.message };
      }
    }
    return { ok: false, message: fallback };
  }
}

// DRAFT -> PUBLISHED. For the version's publisher, the set's owner and admins.
export async function publishMappingSetVersion(
  seriesId: string,
  versionId: string,
): Promise<LifecycleResult> {
  return changeVersionStatus(
    versionUrl(seriesId, versionId, "publish"),
    undefined,
    "Could not publish this version. Please try again.",
  );
}

// PUBLISHED -> WITHDRAWN. The reason is shown with the set.
export async function withdrawMappingSetVersion(
  seriesId: string,
  versionId: string,
  reason: string,
): Promise<LifecycleResult> {
  return changeVersionStatus(
    versionUrl(seriesId, versionId, "withdraw"),
    { reason },
    "Could not withdraw this version. Please try again.",
  );
}
