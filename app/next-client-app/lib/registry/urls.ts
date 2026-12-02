export const mappingSetHref = (seriesId: string) =>
  `/registry/mapping-sets/${encodeURIComponent(seriesId)}`;

export const mappingSetVersionHref = (seriesId: string, versionId: string) =>
  `${mappingSetHref(seriesId)}/versions/${encodeURIComponent(versionId)}`;
