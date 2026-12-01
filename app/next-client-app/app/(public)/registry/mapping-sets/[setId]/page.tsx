import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getMappingSetSeries,
  getMappingSetSeriesVersions,
} from "@/api/registry";
import { MappingSetSeriesDetails } from "@/components/registry/mapping-set-series-details";
import { toSeries } from "@/lib/registry/adapters";

// Shared by generateMetadata and the page within one request.
const loadSeries = cache(async (setId: string) => {
  const series = await getMappingSetSeries(setId);
  if (!series) return null;
  return toSeries(series, await getMappingSetSeriesVersions(setId));
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ setId: string }>;
}): Promise<Metadata> {
  const { setId } = await params;
  const series = await loadSeries(setId);
  return {
    title: series
      ? `${series.title} — Carrot Mappings Registry`
      : "Mapping set — Carrot Mappings Registry",
  };
}

export default async function RegistryMappingSetDetailPage({
  params,
}: {
  params: Promise<{ setId: string }>;
}) {
  const { setId } = await params;
  const series = await loadSeries(setId);
  if (!series) notFound();

  return <MappingSetSeriesDetails series={series} />;
}
