import Link from "next/link";
import { ArrowLeft, Download, Home } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime, orDash, termLabel } from "@/lib/registry/format";
import { mappingSetHref } from "@/lib/registry/urls";
import type {
  Mapping,
  MappingSetBrief,
  MappingSetDetail,
} from "@/types/mapping-registry";
import { CurieMap } from "./curie-map";
import { Detail } from "./detail";
import { LicenseLink } from "./license-link";
import { MappingSetMappingsTable } from "./mapping-set-mappings-table";
import { MappingSetStatusNotice } from "./mapping-set-status-notice";
import { MappingSetVersionActions } from "./mapping-set-version-actions";

export function MappingSetVersionDetails({
  mappingSet,
  isLatest,
  latestVersion,
  originMapping,
  mappingsPage,
  mappingsTotal,
}: {
  mappingSet: MappingSetDetail;
  isLatest: boolean;
  /** The set's latest published version, when it isn't this one. */
  latestVersion?: MappingSetBrief;
  originMapping?: Mapping;
  /**
   * The current page of this version's mappings, or null when they aren't
   * available to the caller (a withdrawn version they can't manage).
   */
  mappingsPage: Mapping[] | null;
  /** How many mappings the version holds across all pages. */
  mappingsTotal: number;
}) {
  const backLinkClass =
    "inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground";

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 py-6">
      <div className="flex items-center justify-between">
        {originMapping ? (
          <Link
            className={backLinkClass}
            href={`/registry/mappings/${originMapping.id}`}
          >
            <ArrowLeft className="size-4" /> Back to mapping{" "}
            {termLabel(originMapping.subject)}
          </Link>
        ) : (
          <Link
            className={backLinkClass}
            href={mappingSetHref(mappingSet.series)}
          >
            <ArrowLeft className="size-4" /> All versions of {mappingSet.title}
          </Link>
        )}
        <Link href="/registry">
          <Button variant="secondary">
            <Home className="size-4" />
          </Button>
        </Link>
      </div>
      <MappingSetStatusNotice
        mappingSet={mappingSet}
        latestVersion={latestVersion}
      />
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-lg font-semibold">Mapping set version details</h2>
          <MappingSetVersionActions mappingSet={mappingSet} />
        </div>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Detail label="Title" value={mappingSet.title} />
          {mappingSet.description ? (
            <Detail label="Description" value={mappingSet.description} />
          ) : null}
          <Detail label="Published by" value={orDash(mappingSet.publisher)} />
          <div className="flex items-end gap-2">
            <Detail label="Version" value={mappingSet.set_version} />
            {isLatest && <Badge variant="secondary">Latest</Badge>}
            {mappingSet.status !== "PUBLISHED" && (
              <Badge variant="outline">{mappingSet.status}</Badge>
            )}
          </div>
          <Detail
            label="License"
            value={<LicenseLink license={mappingSet.license} />}
          />
          <Detail
            label="Published on"
            value={formatDateTime(mappingSet.published_at)}
          />
          {mappingsPage && (
            <Detail label="Mappings" value={String(mappingsTotal)} />
          )}
          <CurieMap curieMap={mappingSet.curie_map} />
        </dl>

        {/* A withdrawn version's mappings and file are only for its managers. */}
        {mappingsPage && (
          <div className="border-t pt-5">
            <div className="flex items-center justify-between">
              <h2 className="mb-3 text-lg font-semibold">
                Mappings in this version
              </h2>{" "}
              {mappingSet.has_file && (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                >
                  <a
                    href={`/api/registry/download/${encodeURIComponent(mappingSet.series)}/${encodeURIComponent(mappingSet.id)}`}
                    download
                  >
                    <Download className="size-4" /> Download SSSOM file
                  </a>
                </Button>
              )}
            </div>

            <MappingSetMappingsTable
              mappingSetId={mappingSet.id}
              mappings={mappingsPage}
              total={mappingsTotal}
            />
          </div>
        )}
      </div>
    </div>
  );
}
