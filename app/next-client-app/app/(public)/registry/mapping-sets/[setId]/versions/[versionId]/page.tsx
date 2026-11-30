import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MappingSetVersionDetails } from "@/components/registry/mapping-set-version-details";
import { paginate, sortRecords } from "@/lib/registry/client-search";
import {
  getMappingById,
  getMappingSetSeriesById,
} from "@/lib/registry/mock-data";

const DEFAULT_PAGE_SIZE = 10;

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function findVersion(setId: string, versionId: string) {
  const series = getMappingSetSeriesById(setId);
  const mappingSet = series?.versions.find((v) => v.id === versionId);
  return series && mappingSet ? { series, mappingSet } : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ setId: string; versionId: string }>;
}): Promise<Metadata> {
  const { setId, versionId } = await params;
  const found = findVersion(setId, versionId);
  return {
    title: found
      ? `${found.mappingSet.title} v${found.mappingSet.version} — Carrot Mappings Registry`
      : "Mapping set version — Carrot Mappings Registry",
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
  const found = findVersion(setId, versionId);
  if (!found) notFound();
  const { series, mappingSet } = found;

  const candidate = fromMapping ? getMappingById(fromMapping) : undefined;
  const originMapping =
    candidate && mappingSet.mappings.some((item) => item.id === candidate.id)
      ? candidate
      : undefined;

  // Mock paging; the Registry API will page and sort once integrated.
  const sorted = sortRecords(
    mappingSet.mappings,
    ordering
      ? {
          key: ordering.replace(/^-/, ""),
          direction: ordering.startsWith("-") ? "desc" : "asc",
        }
      : null,
  );
  const mappingsPage = paginate(
    sorted,
    positiveInt(p, 1),
    positiveInt(page_size, DEFAULT_PAGE_SIZE),
  );

  return (
    <MappingSetVersionDetails
      mappingSet={mappingSet}
      isLatest={series.versions[0]?.id === mappingSet.id}
      originMapping={originMapping}
      mappingsPage={mappingsPage}
      mappingsTotal={mappingSet.mappings.length}
    />
  );
}
