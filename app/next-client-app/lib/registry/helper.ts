import { getMappingSetVersion } from "@/api/registry-read";
import { getScanReportPermissions } from "@/api/scanreports";
import {
  LifecycleResult,
  MappingSet,
  MappingSetDetail,
  MappingSetSeries,
  RegistryImportJob,
  SssomUploadCheck,
  UploadFailure,
} from "@/types/mapping-registry";
import { getServerSession } from "next-auth";
import { options } from "@/auth/options";
import { enableRegistrySssomUploads } from "@/constants";
import {
  IMPORTS_URL,
  SSSOM_UPLOAD_FILE_FIELD,
} from "@/constants/mapping-registry";
import { ApiError } from "../api/error";
import type { RegistryPublishJob } from "@/api/registry";
import request from "../api/request";

/**
 * Whether to offer the caller an upload of a new version of a set that was
 * uploaded from an SSSOM file (Carrot sets get new versions from their Scan
 * Report), when SSSOM uploads are enabled.
 *
 * The series API has no set-level permission, so this asks the newest
 * version, whose `can_manage` covers the set's owner, registry admins and
 * that version's publisher. Only the owner may add versions, so the others
 * see the button but the file check reports `set_uri_not_owned`.
 */
export async function canUploadVersion(
  series: MappingSetSeries,
  versions: MappingSet[],
): Promise<boolean> {
  if (enableRegistrySssomUploads !== "true") return false;
  if (series.source_scan_report || versions.length === 0) return false;
  const session = await getServerSession(options);
  if (!session?.token?.user) return false;
  return canManageNewest(series, versions);
}

/**
 * Whether to link the caller to the set's source Scan Report in Mapper: for
 * signed-in users who may manage the set (its newest version's `can_manage`)
 * or who can open that Scan Report. Others, including signed-in users without
 * access to the Scan Report, would only reach a page they can't see.
 */
export async function canSeeSourceScanReport(
  series: MappingSetSeries,
  versions: MappingSet[],
): Promise<boolean> {
  if (!series.source_scan_report) return false;
  const session = await getServerSession(options);
  if (!session?.token?.user) return false;
  const [canManage, { permissions }] = await Promise.all([
    canManageNewest(series, versions),
    getScanReportPermissions(String(series.source_scan_report)),
  ]);
  // Any permission (CanView, CanEdit, CanAdmin, IsAuthor) means access.
  return canManage || permissions.length > 0;
}

// The series API has no set-level permission, so ask the newest version.
async function canManageNewest(
  series: MappingSetSeries,
  versions: MappingSet[],
): Promise<boolean> {
  if (versions.length === 0) return false;
  const newest = await getMappingSetVersion(series.id, versions[0].id).catch(
    () => null,
  );
  return newest?.can_manage ?? false;
}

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

export async function changeVersionStatus(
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
