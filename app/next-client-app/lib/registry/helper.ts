/**
 * Pure Registry helpers, safe to import from client components. Helpers that
 * need the session or call the API live in ./helper.server.
 */
import type {
  RegistryImportJob,
  SssomUploadCheck,
  UploadFailure,
} from "@/types/mapping-registry";
import {
  IMPORTS_URL,
  SSSOM_UPLOAD_FILE_FIELD,
} from "@/constants/mapping-registry";
import type { RegistryPublishJob } from "@/api/registry";
import { ApiError } from "../api/error";

export const importUrl = (importJobId: string) =>
  `${IMPORTS_URL}${encodeURIComponent(importJobId)}/`;

export const isUploadCheck = (data: unknown): data is SssomUploadCheck =>
  !!data &&
  typeof data === "object" &&
  Array.isArray((data as SssomUploadCheck).issues);

// Field errors from the serializer, e.g. {"accept_terms": ["..."]}.
export const fieldErrorMessage = (data: unknown): string | null => {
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

export const uploadFailure = (
  error: unknown,
  fallback: string,
): UploadFailure => {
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
};

export const hasFile = (formData: FormData) => {
  const file = formData.get(SSSOM_UPLOAD_FILE_FIELD);
  return file instanceof File && file.size > 0;
};

// An import job in the shape publish tracking uses.
export const toPublishJob = (job: RegistryImportJob): RegistryPublishJob => ({
  import_job_id: job.id,
  status: job.status,
  set_version: job.set_version,
  set_uri: job.set_uri,
  series: job.mapping_set?.series ?? null,
  mapping_set: job.mapping_set?.id ?? null,
  error_message: job.error_message,
});

export const versionUrl = (
  seriesId: string,
  versionId: string,
  action: string,
) =>
  `v2/registry/mapping-sets/${encodeURIComponent(seriesId)}/versions/${encodeURIComponent(versionId)}/${action}/`;
