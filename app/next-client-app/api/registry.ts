"use server";

import request from "@/lib/api/request";
import { ApiError } from "@/lib/api/error";
import { SSSOM_UPLOAD_FILE_FIELD } from "@/constants/mapping-registry";
import type {
  ImportJobStatus,
  MappingSetDetail,
  RegistryImportJob,
  SssomUploadCheck,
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

// The set's title, version, licence and description come from the file
// itself: the request carries only the file, the status the new version
// gets, and the uploader's acceptance of the Registry Terms.
const IMPORTS_URL = "v2/registry/imports/";
const IMPORT_VALIDATE_URL = "v2/registry/imports/validate/";
const importUrl = (importJobId: string) =>
  `${IMPORTS_URL}${encodeURIComponent(importJobId)}/`;

type UploadFailure = {
  ok: false;
  message: string;
  // The file's issues, when the API rejected the file or its set version.
  check?: SssomUploadCheck;
};

const isUploadCheck = (data: unknown): data is SssomUploadCheck =>
  !!data &&
  typeof data === "object" &&
  Array.isArray((data as SssomUploadCheck).issues);

// Field errors from the serializer, e.g. {"accept_terms": ["..."]}.
const fieldErrorMessage = (data: unknown): string | null => {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const messages = Object.values(data as Record<string, unknown>).flatMap(
    (value) =>
      Array.isArray(value)
        ? value.filter((item) => typeof item === "string")
        : typeof value === "string"
          ? [value]
          : [],
  );
  return messages.length ? messages.join(" ") : null;
};

function uploadFailure(error: unknown, fallback: string): UploadFailure {
  if (error instanceof ApiError) {
    if (isUploadCheck(error.data)) {
      return {
        ok: false,
        message:
          error.status === 409
            ? "This version can't be added to its mapping set."
            : "The SSSOM file has problems to fix before it can be uploaded.",
        check: error.data,
      };
    }
    if (error.status === 401) {
      return { ok: false, message: "Sign in again to upload to the Registry." };
    }
    if (error.status === 413) {
      return { ok: false, message: "The SSSOM file is too large." };
    }
    if (error.status === 503) {
      return {
        ok: false,
        message: "The import couldn't be started. Please try again later.",
      };
    }
    const fields = fieldErrorMessage(error.data);
    if (fields) return { ok: false, message: fields };
    if (error.message !== "An error occurred") {
      return { ok: false, message: error.message };
    }
  }
  return { ok: false, message: fallback };
}

const hasFile = (formData: FormData) => {
  const file = formData.get(SSSOM_UPLOAD_FILE_FIELD);
  return file instanceof File && file.size > 0;
};

// An import job in the shape publish tracking uses.
const toPublishJob = (job: RegistryImportJob): RegistryPublishJob => ({
  import_job_id: job.id,
  status: job.status,
  set_version: job.set_version,
  set_uri: job.set_uri,
  series: job.mapping_set?.series ?? null,
  mapping_set: job.mapping_set?.id ?? null,
  error_message: job.error_message,
});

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
 * Uploads an SSSOM file to the Registry. Its mapping_set_id decides whether
 * it is a new mapping set or a new version of one the uploader owns.
 *
 * Takes FormData with the file (in SSSOM_UPLOAD_FILE_FIELD), `status`,
 * `accept_terms` and `terms_version`; the API checks the file's metadata,
 * stores it and queues its import.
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
export async function getSssomImportJob(
  importJobId: string,
): Promise<
  { ok: true; job: RegistryPublishJob } | { ok: false; message: string }
> {
  try {
    const job = await request<RegistryImportJob>(importUrl(importJobId), {
      cache: "no-store",
    });
    return { ok: true, job: toPublishJob(job) };
  } catch (error) {
    if (error instanceof ApiError && error.message !== "An error occurred") {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: "Could not load the import job." };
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

type LifecycleResult =
  | { ok: true; mappingSet: MappingSetDetail }
  | { ok: false; message: string };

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
