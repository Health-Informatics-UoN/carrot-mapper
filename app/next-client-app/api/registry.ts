"use server";

import request from "@/lib/api/request";
import { ApiError } from "@/lib/api/error";
import type {
  ApiMapping,
  ApiMappingSetDetail,
  ApiMappingSetListItem,
  ApiMappingSetSeries,
  RegistryListParams,
} from "@/types/mapping-registry";

/* ---- Interfaces ---- */

export type ReleaseType = "major" | "minor" | "patch";

export interface PublishToRegistryPayload {
  title: string;
  description: string;
  release_type: ReleaseType;
  include_author_orcid_ids: boolean;
  license: string;
}

interface RegistryPublishResponse {
  import_job_id: string;
  status: string;
  set_version: string;
}

export interface RegistryPublishVersions {
  latest_version: string | null;
  next_versions: Record<ReleaseType, string>;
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
  { ok: true; job: RegistryPublishResponse } | { ok: false; message: string }
> {
  try {
    const job = await request<RegistryPublishResponse>(
      publishUrl(scanReportId),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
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

/* ---- Read: mappings, mapping sets and their versions ---- */

const enc = encodeURIComponent;

const readKeys = {
  mappings: "v2/registry/mappings/",
  mapping: (id: string) => `v2/registry/mappings/${enc(id)}/`,
  mappingSets: "v2/registry/mapping-sets/",
  series: (seriesId: string) => `v2/registry/mapping-sets/${enc(seriesId)}/`,
  version: (seriesId: string, versionId: string) =>
    `v2/registry/mapping-sets/${enc(seriesId)}/versions/${enc(versionId)}/`,
  versionMappings: (seriesId: string, versionId: string) =>
    `v2/registry/mapping-sets/${enc(seriesId)}/versions/${enc(versionId)}/mappings/`,
};

const withParams = (url: string, params: RegistryListParams = {}) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  });
  const qs = query.toString();
  return qs ? `${url}?${qs}` : url;
};

const EMPTY_PAGE = { count: 0, next: null, previous: null, results: [] };

async function getPage<T>(
  url: string,
  params?: RegistryListParams,
): Promise<PaginatedResponse<T>> {
  try {
    return await request<PaginatedResponse<T>>(withParams(url, params), {
      cache: "no-store",
    });
  } catch (error) {
    console.warn(`Failed to fetch ${url}:`, error);
    return EMPTY_PAGE;
  }
}

/** A single resource, or null when the API says it doesn't exist (or isn't visible). */
async function getOrNull<T>(url: string): Promise<T | null> {
  try {
    return await request<T>(url, { cache: "no-store" });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function getRegistryMappings(params?: RegistryListParams) {
  return getPage<ApiMapping>(readKeys.mappings, params);
}

export async function getRegistryMapping(id: string) {
  // Mapping ids are integers; anything else can't exist.
  if (!/^\d+$/.test(id)) return null;
  return getOrNull<ApiMapping>(readKeys.mapping(id));
}

export async function getRegistryMappingSets(params?: RegistryListParams) {
  return getPage<ApiMappingSetListItem>(readKeys.mappingSets, params);
}

export async function getMappingSetSeries(seriesId: string) {
  if (!isUuid(seriesId)) return null;
  return getOrNull<ApiMappingSetSeries>(readKeys.series(seriesId));
}

export async function getMappingSetVersion(
  seriesId: string,
  versionId: string,
) {
  if (!isUuid(seriesId) || !isUuid(versionId)) return null;
  return getOrNull<ApiMappingSetDetail>(readKeys.version(seriesId, versionId));
}

export async function getMappingSetVersionMappings(
  seriesId: string,
  versionId: string,
  params?: RegistryListParams,
) {
  return getPage<ApiMapping>(
    readKeys.versionMappings(seriesId, versionId),
    params,
  );
}

/**
 * Every version of a series the caller may see, with full list fields
 * (counts, description, publisher). Visibility is enforced by the API.
 */
export async function getMappingSetSeriesVersions(seriesId: string) {
  const versions: ApiMappingSetListItem[] = [];
  for (let page = 1; ; page++) {
    const res = await getPage<ApiMappingSetListItem>(readKeys.mappingSets, {
      series: seriesId,
      status: "PUBLISHED,WITHDRAWN,DRAFT",
      page_size: 50,
      p: page,
    });
    versions.push(...res.results);
    if (!res.next) return versions;
  }
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}
