export const mappingSetHref = (seriesId: string) =>
  `/registry/mapping-sets/${encodeURIComponent(seriesId)}`;

export const mappingSetVersionHref = (seriesId: string, versionId: string) =>
  `${mappingSetHref(seriesId)}/versions/${encodeURIComponent(versionId)}`;

/** SPDX's page for a licence id, e.g. CC0-1.0. */
export const licenseHref = (spdxId: string) =>
  `https://spdx.org/licenses/${encodeURIComponent(spdxId)}`;
