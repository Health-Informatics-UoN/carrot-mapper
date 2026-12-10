import Link from "next/link";
import { ArrowRight, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import {
  EMPTY,
  describingVersion,
  formatDateTime,
  latestPublishedId,
  orDash,
} from "@/lib/registry/format";
import type { MappingSet, MappingSetSeries } from "@/types/mapping-registry";
import { Detail } from "./detail";
import { BackToResultsLink } from "./back-to-results-link";
import { MappingSetVersionsTable } from "./mapping-set-versions-table";
import { Tooltips } from "../core/Tooltips";
import { cn } from "@/lib/utils";
import { PublishToRegistryDialog } from "../scanreports/registry/PublishToRegistryDialog";

export function MappingSetSeriesDetails({
  series,
  versions,
  canUploadVersion,
  canSeeSourceScanReport,
}: {
  series: MappingSetSeries;
  /** The series' versions with full details, newest first. */
  versions: MappingSet[];
  /** Whether the caller may upload a new version of this (uploaded) set. */
  canUploadVersion: boolean;
  /** Whether the caller may manage the set or open its source Scan Report. */
  canSeeSourceScanReport: boolean;
}) {
  const latestId = latestPublishedId(series);
  const latest = versions.find((version) => version.id === latestId);
  const described = describingVersion(series, versions);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 py-6">
      <div className="flex items-center justify-between">
        <BackToResultsLink
          fallbackHref="/registry/mapping-sets"
          sessionKey={RESULTS_URL_KEYS.mappingSets}
        />
        <Link href="/registry">
          <Button variant="secondary">
            <Home className="size-4" />
          </Button>
        </Link>
      </div>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Mapping set details</h2>
          {series.source_scan_report && canSeeSourceScanReport && (
            <Button asChild size="sm" variant="outline">
              <Link href={`/scanreports/${series.source_scan_report}`}>
                Source scan report in Mapper
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          )}
        </div>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Detail label="Title" value={described?.title ?? series.set_uri} />
          {described?.description ? (
            <Detail label="Description" value={described.description} />
          ) : null}
          <Detail label="Published by" value={orDash(described?.publisher)} />
          <Detail
            label="Latest version"
            value={latest ? latest.set_version : EMPTY}
          />
          <Detail label="Versions" value={String(versions.length)} />
          <Detail
            label="Last published on"
            value={formatDateTime(latest?.published_at)}
          />
        </dl>

        <div className="border-t pt-5">
          <div
            className={cn(
              "flex items-center",
              series.source_scan_report ? "gap-1" : "justify-between",
            )}
          >
            <h2 className="text-lg font-semibold">Versions</h2>
            {/* If the mapping set has a source scan report, show a tooltip explaining that the versions are the ones that were published to the Registry. */}
            {series.source_scan_report ? (
              <Tooltips
                content="This is the list of versions of this mapping set. Go to the source scan report in Mapper to see the mapping rules that were used to create this mapping set or to publish a new version."
                side="top"
              />
            ) : (
              // A set uploaded from an SSSOM file gets new versions by
              // uploading another file, for those who may manage it.
              canUploadVersion && (
                <PublishToRegistryDialog
                  type="sssom-upload"
                  setUri={series.set_uri}
                  // A new version must be higher than every version,
                  // drafts and withdrawn ones included.
                  latestVersion={versions[0]?.set_version ?? null}
                />
              )
            )}
          </div>

          <MappingSetVersionsTable
            versions={versions}
            latestVersionId={latestId}
          />
        </div>
      </div>
    </div>
  );
}
