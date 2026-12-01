import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getMappingSetSeries,
  getMappingSetVersion,
  getRegistryMapping,
} from "@/api/registry";
import { MappingDetails } from "@/components/registry/mapping-details";
import {
  latestPublishedId,
  toMapping,
  toMappingSet,
} from "@/lib/registry/adapters";

// Shared by generateMetadata and the page within one request.
const loadMapping = cache((id: string) => getRegistryMapping(id));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const mapping = await loadMapping(id);
  return {
    title: mapping
      ? `${toMapping(mapping).sourceTerm} — Carrot Mappings Registry`
      : "Mapping — Carrot Mappings Registry",
  };
}

export default async function RegistryMappingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fromMappingSet?: string }>;
}) {
  const { id } = await params;
  const { fromMappingSet } = await searchParams;
  const apiMapping = await loadMapping(id);
  if (!apiMapping) notFound();
  const mapping = toMapping(apiMapping);

  const [parent, series] = await Promise.all([
    fromMappingSet === mapping.mappingSetId
      ? getMappingSetVersion(mapping.seriesId, mapping.mappingSetId)
      : Promise.resolve(null),
    getMappingSetSeries(mapping.seriesId),
  ]);

  // Point at the latest published version when this mapping is in an older one.
  const latestId = latestPublishedId(series);
  const newerVersion =
    latestId && latestId !== mapping.mappingSetId
      ? await getMappingSetVersion(mapping.seriesId, latestId)
      : null;

  return (
    <MappingDetails
      mapping={mapping}
      parentSet={parent ? toMappingSet(parent) : undefined}
      newerVersion={newerVersion ? toMappingSet(newerVersion) : undefined}
    />
  );
}
