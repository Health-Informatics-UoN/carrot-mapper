/**
 * Registry reads for Server Components. Deliberately not "use server": server
 * actions run one at a time per client and can't be cancelled, so client-side
 * search goes through the /api/registry/[resource] Route Handler instead.
 */
import request from "@/lib/api/request";
import { ApiError } from "@/lib/api/error";
import type {
  Mapping,
  MappingSetDetail,
  MappingSet,
  MappingSetSeries,
  RegistryListParams,
} from "@/types/mapping-registry";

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

/**
 * A page of a list. A 404 (the parent resource doesn't exist, or the page is
 * past the end) is an empty page; any other failure, such as Django being
 * down, throws so the route's error boundary shows instead of "0 results".
 */
async function getPage<T>(
  url: string,
  params?: RegistryListParams,
): Promise<PaginatedResponse<T>> {
  try {
    return await request<PaginatedResponse<T>>(withParams(url, params), {
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return EMPTY_PAGE;
    throw error;
  }
}

/** The version a 410 Gone names: a withdrawn version's content was asked for. */
export type WithdrawnVersionRef = { series: string; mapping_set: string };

/**
 * The withdrawn version behind an error, when the API refused a withdrawn
 * version's mappings or file to a caller who can't manage it; else null.
 */
export function withdrawnVersionOf(error: unknown): WithdrawnVersionRef | null {
  if (!(error instanceof ApiError) || error.status !== 410) return null;
  const data = error.data as Partial<WithdrawnVersionRef> | undefined;
  return typeof data?.series === "string" &&
    typeof data?.mapping_set === "string"
    ? { series: data.series, mapping_set: data.mapping_set }
    : null;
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

export async function getRegistryMapping(id: string) {
  // Mapping ids are integers; anything else can't exist.
  if (!/^\d+$/.test(id)) return null;
  return getOrNull<Mapping>(readKeys.mapping(id));
}

export async function getMappingSetSeries(seriesId: string) {
  if (!isUuid(seriesId)) return null;
  return getOrNull<MappingSetSeries>(readKeys.series(seriesId));
}

export async function getMappingSetVersion(
  seriesId: string,
  versionId: string,
) {
  if (!isUuid(seriesId) || !isUuid(versionId)) return null;
  return getOrNull<MappingSetDetail>(readKeys.version(seriesId, versionId));
}

export async function getMappingSetVersionMappings(
  seriesId: string,
  versionId: string,
  params?: RegistryListParams,
) {
  if (!isUuid(seriesId) || !isUuid(versionId)) return EMPTY_PAGE;
  return getPage<Mapping>(
    readKeys.versionMappings(seriesId, versionId),
    params,
  );
}

/**
 * Every version of a series the caller may see, with full list fields
 * (counts, description, publisher). Visibility is enforced by the API.
 */
export async function getMappingSetSeriesVersions(seriesId: string) {
  const versions: MappingSet[] = [];
  for (let page = 1; ; page++) {
    const res = await getPage<MappingSet>(readKeys.mappingSets, {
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
