import "server-only";

import { getServerSession } from "next-auth";
import { getMappingSetVersion } from "@/api/registry-read";
import { getScanReportPermissions } from "@/api/scanreports";
import { options } from "@/auth/options";
import { enableRegistrySssomUploads } from "@/constants";
import type {
  LifecycleResult,
  MappingSet,
  MappingSetDetail,
  MappingSetSeries,
} from "@/types/mapping-registry";
import { ApiError } from "../api/error";
import request from "../api/request";

/**
 * Registry helpers that need the session or call the API. Pure helpers that
 * client components may use live in ./helper.
 */

/**
 * Whether to offer the caller an upload of a new version of a set that was
 * uploaded from an SSSOM file (Carrot sets get new versions from their Scan
 * Report), when SSSOM uploads are enabled.
 *
 * Only the set's owner may add versions; the upload check refuses anyone
 * else with `set_uri_not_owned`, registry admins and other versions'
 * publishers included, so they don't get the button.
 */
export async function canUploadVersion(
  series: MappingSetSeries,
): Promise<boolean> {
  if (enableRegistrySssomUploads !== "true") return false;
  if (series.source_scan_report) return false;
  const session = await getServerSession(options);
  if (!session?.token?.user) return false;
  return series.can_add_version;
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
  // Any permission (CanView, CanEdit, CanAdmin, IsAuthor) means access.
  const { permissions } = await getScanReportPermissions(
    String(series.source_scan_report),
  );
  if (permissions.length > 0) return true;
  // The series has no set-level permission, so ask its newest version.
  const newest = versions[0]
    ? await getMappingSetVersion(series.id, versions[0].id).catch(() => null)
    : null;
  return newest?.can_manage ?? false;
}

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
