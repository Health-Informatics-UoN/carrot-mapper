"use server";

import request from "@/lib/api/request";
import { ApiError } from "@/lib/api/error";
import { IMPORT_VALIDATE_URL, IMPORTS_URL } from "@/constants/mapping-registry";
import {
  hasFile,
  uploadFailure,
  toPublishJob,
  importUrl,
  versionUrl,
} from "@/lib/registry/helper";
import { changeVersionStatus } from "@/lib/registry/helper.server";
import type {
  ImportJobStatus,
  LifecycleResult,
  RegistryImportJob,
  SssomUploadCheck,
  UploadFailure,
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
  // SSSOM uploads only: the set the file is for, and why the import failed.
  set_uri?: string;
  error_message?: string;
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

export async function getRegistryPublishVersions(scanReportId: string): Promise<
  | { ok: true; versions: RegistryPublishVersions }
  // `status` is the API's HTTP status, absent when the API wasn't reached.
  | { ok: false; message: string; status?: number }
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
    const status = error instanceof ApiError ? error.status : undefined;
    if (error instanceof ApiError && error.message !== "An error occurred") {
      return { ok: false, message: error.message, status };
    }
    return {
      ok: false,
      message: "Could not load the mapping set's versions.",
      status,
    };
  }
}

export async function publishCarrotMappingsToRegistry(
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

/* ---- SSSOM file uploads ---- */

/**
 * Checks an SSSOM file without importing it: its issues and what its
 * metadata says. Takes FormData with the file (in SSSOM_UPLOAD_FILE_FIELD)
 * and optionally the status; nothing is stored.
 */
export async function validateSssomUpload(
  formData: FormData,
): Promise<{ ok: true; check: SssomUploadCheck } | UploadFailure> {
  if (!hasFile(formData)) {
    return { ok: false, message: "Choose an SSSOM file to check." };
  }
  try {
    const check = await request<SssomUploadCheck>(IMPORT_VALIDATE_URL, {
      method: "POST",
      body: formData,
    });
    return { ok: true, check };
  } catch (error) {
    return uploadFailure(error, "Could not check the SSSOM file.");
  }
}

/**
 * Uploads an SSSOM file to the Registry as either a new mapping set
 * or a new version of an existing set owned by the uploader, based
 * on the file's `mapping_set_id`.
 *
 * Mapping set metadata (title, version, licence and description)
 * is extracted directly from the file.
 *
 * Accepts FormData containing the file (SSSOM_UPLOAD_FILE_FIELD),
 * `status`, `accept_terms` and `terms_version`.
 *
 * The API validates the file's metadata, stores the file and queues
 * it for import.
 */
export async function uploadSssomToRegistry(
  formData: FormData,
): Promise<{ ok: true; job: RegistryPublishJob } | UploadFailure> {
  if (!hasFile(formData)) {
    return { ok: false, message: "Choose an SSSOM file to upload." };
  }
  try {
    const accepted = await request<{
      import_job_id: string;
      status: ImportJobStatus;
      set_uri: string;
      set_version: string;
    }>(IMPORTS_URL, { method: "POST", body: formData });
    return {
      ok: true,
      job: {
        import_job_id: accepted.import_job_id,
        status: accepted.status,
        set_version: accepted.set_version,
        set_uri: accepted.set_uri,
      },
    };
  } catch (error) {
    return uploadFailure(
      error,
      "Could not upload the SSSOM file. Please try again.",
    );
  }
}

// One of the caller's SSSOM import jobs, for following its progress.
export async function getSssomImportJob(importJobId: string): Promise<
  | { ok: true; job: RegistryPublishJob }
  // `status` is the API's HTTP status, absent when the API wasn't reached.
  | { ok: false; message: string; status?: number }
> {
  try {
    const job = await request<RegistryImportJob>(importUrl(importJobId), {
      cache: "no-store",
    });
    return { ok: true, job: toPublishJob(job) };
  } catch (error) {
    const status = error instanceof ApiError ? error.status : undefined;
    if (error instanceof ApiError && error.message !== "An error occurred") {
      return { ok: false, message: error.message, status };
    }
    return { ok: false, message: "Could not load the import job.", status };
  }
}

// The caller's SSSOM imports still in progress, newest first, so a page can
// show progress again after a reload. Empty if they can't be loaded.
export async function getInFlightSssomImports(): Promise<RegistryPublishJob[]> {
  const query = new URLSearchParams({
    status: "PENDING,RUNNING",
    origin: "SSSOM_UPLOAD",
  });
  try {
    const page = await request<PaginatedResponse<RegistryImportJob>>(
      `${IMPORTS_URL}?${query}`,
      { cache: "no-store" },
    );
    return page.results.map(toPublishJob);
  } catch {
    return [];
  }
}

/* ---- Mapping set version lifecycle ---- */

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
