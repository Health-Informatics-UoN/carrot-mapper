import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getMappingSetSeries,
  getMappingSetVersion,
  getRegistryMapping,
  withdrawnVersionOf,
} from "@/api/registry-read";
import { MappingDetails } from "@/components/registry/mapping-details";
import { WithdrawnMapping } from "@/components/registry/withdrawn-mapping";
import {
  isOlderThanLatestPublished,
  latestPublishedId,
  termLabel,
} from "@/lib/registry/format";

// Shared by generateMetadata and the page within one request. A mapping in a
// withdrawn version the viewer can't manage comes back as that version.
const loadMapping = cache(async (id: string) => {
  try {
    return { mapping: await getRegistryMapping(id), withdrawn: null };
  } catch (error) {
    const withdrawn = withdrawnVersionOf(error);
    if (withdrawn) return { mapping: null, withdrawn };
    throw error;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { mapping, withdrawn } = await loadMapping(id);
  return {
    title: mapping
      ? `${termLabel(mapping.subject)} — Carrot Mapping Registry`
      : withdrawn
        ? "Mapping no longer available — Carrot Mapping Registry"
        : "Mapping — Carrot Mapping Registry",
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
  const { mapping, withdrawn } = await loadMapping(id);
  if (withdrawn) {
    return (
      <WithdrawnMapping
        mappingSet={await getMappingSetVersion(
          withdrawn.series,
          withdrawn.mapping_set,
        )}
      />
    );
  }
  if (!mapping) notFound();
  const { id: versionId, series: seriesId } = mapping.mapping_set;

  const [mappingSet, series] = await Promise.all([
    getMappingSetVersion(seriesId, versionId),
    getMappingSetSeries(seriesId),
  ]);

  // Point at the latest published version when this mapping is in an older one.
  const latestId = latestPublishedId(series);
  const newerVersion =
    latestId && isOlderThanLatestPublished(series, versionId)
      ? await getMappingSetVersion(seriesId, latestId)
      : null;

  return (
    <MappingDetails
      mapping={mapping}
      parentSet={
        fromMappingSet === versionId ? (mappingSet ?? undefined) : undefined
      }
      curieMap={mappingSet?.curie_map}
      newerVersion={newerVersion ?? undefined}
    />
  );
}
