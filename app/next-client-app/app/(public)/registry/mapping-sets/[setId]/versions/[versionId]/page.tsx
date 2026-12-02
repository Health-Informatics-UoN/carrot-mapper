import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getMappingSetSeries,
  getMappingSetVersion,
  getMappingSetVersionMappings,
  getRegistryMapping,
} from "@/api/registry-read";
import { MappingSetVersionDetails } from "@/components/registry/mapping-set-version-details";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/constants/mapping-registry";
import { latestPublishedId } from "@/lib/registry/format";
import { toApiOrdering } from "@/lib/registry/query";

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// Shared by generateMetadata and the page within one request.
const loadVersion = cache((setId: string, versionId: string) =>
  getMappingSetVersion(setId, versionId),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ setId: string; versionId: string }>;
}): Promise<Metadata> {
  const { setId, versionId } = await params;
  const version = await loadVersion(setId, versionId);
  return {
    title: version
      ? `${version.title} v${version.set_version} — Carrot Mapping Registry`
      : "Mapping set version — Carrot Mapping Registry",
  };
}

export default async function RegistryMappingSetVersionPage({
  params,
  searchParams,
}: {
  params: Promise<{ setId: string; versionId: string }>;
  searchParams: Promise<{
    fromMapping?: string;
    p?: string;
    page_size?: string;
    ordering?: string;
  }>;
}) {
  const { setId, versionId } = await params;
  const { fromMapping, p, page_size, ordering } = await searchParams;
  const pageSize = positiveInt(page_size, DEFAULT_PAGE_SIZE);

  const [version, series, mappingsPage, candidate] = await Promise.all([
    loadVersion(setId, versionId),
    getMappingSetSeries(setId),
    getMappingSetVersionMappings(setId, versionId, {
      p: positiveInt(p, 1),
      page_size: PAGE_SIZE_OPTIONS.includes(pageSize)
        ? pageSize
        : DEFAULT_PAGE_SIZE,
      ordering: toApiOrdering(ordering, "mappings"),
    }),
    fromMapping ? getRegistryMapping(fromMapping) : Promise.resolve(null),
  ]);
  if (!version || !series) notFound();

  const originMapping =
    candidate && candidate.mapping_set.id === version.id
      ? candidate
      : undefined;

  return (
    <MappingSetVersionDetails
      mappingSet={version}
      isLatest={latestPublishedId(series) === version.id}
      originMapping={originMapping}
      mappingsPage={mappingsPage.results}
      mappingsTotal={mappingsPage.count}
    />
  );
}
