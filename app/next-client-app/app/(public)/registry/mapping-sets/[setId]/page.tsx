import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MappingSetSeriesDetails } from "@/components/registry/mapping-set-series-details";
import { getMappingSetSeriesById } from "@/lib/registry/mock-data";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ setId: string }>;
}): Promise<Metadata> {
  const { setId } = await params;
  const series = getMappingSetSeriesById(setId);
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
  const series = getMappingSetSeriesById(setId);
  if (!series) notFound();

  return <MappingSetSeriesDetails series={series} />;
}
