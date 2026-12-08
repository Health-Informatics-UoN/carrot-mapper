import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getMappingSetSeries,
  getMappingSetSeriesVersions,
} from "@/api/registry-read";
import { MappingSetSeriesDetails } from "@/components/registry/mapping-set-series-details";
import { describingVersion, orderVersions } from "@/lib/registry/format";
import {
  canSeeSourceScanReport,
  canUploadVersion,
} from "@/lib/registry/helper.server";

// Shared by generateMetadata and the page within one request.
const loadSeries = cache(async (setId: string) => {
  const series = await getMappingSetSeries(setId);
  if (!series) return null;
  const versions = orderVersions(
    series,
    await getMappingSetSeriesVersions(setId),
  );
  return { series, versions };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ setId: string }>;
}): Promise<Metadata> {
  const { setId } = await params;
  const loaded = await loadSeries(setId);
  return {
    title: loaded
      ? `${describingVersion(loaded.series, loaded.versions)?.title ?? loaded.series.set_uri} — Carrot Mapping Registry`
      : "Mapping set — Carrot Mapping Registry",
  };
}

export default async function RegistryMappingSetDetailPage({
  params,
}: {
  params: Promise<{ setId: string }>;
}) {
  const { setId } = await params;
  const loaded = await loadSeries(setId);
  if (!loaded) notFound();

  const [canUpload, canSeeScanReport] = await Promise.all([
    canUploadVersion(loaded.series, loaded.versions),
    canSeeSourceScanReport(loaded.series, loaded.versions),
  ]);

  return (
    <MappingSetSeriesDetails
      series={loaded.series}
      versions={loaded.versions}
      canUploadVersion={canUpload}
      canSeeSourceScanReport={canSeeScanReport}
    />
  );
}
