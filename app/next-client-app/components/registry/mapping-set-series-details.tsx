import Link from "next/link";
import { Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import { EMPTY, formatDate, orDash } from "@/lib/registry/format";
import type { MappingSet, MappingSetSeries } from "@/types/mapping-registry";
import { Detail } from "./detail";
import { BackToResultsLink } from "./back-to-results-link";
import { MappingSetVersionsTable } from "./mapping-set-versions-table";

export function MappingSetSeriesDetails({
  series,
  versions,
}: {
  series: MappingSetSeries;
  /** The series' versions with full details, newest first. */
  versions: MappingSet[];
}) {
  const latest = versions[0];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 py-6">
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
        <div className="rounded-lg border p-4">
          <h1 className="text-lg font-semibold">
            Mapping Set: {latest?.title ?? series.set_uri}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {latest?.description}
          </p>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Detail label="Published by" value={orDash(latest?.publisher)} />
          <Detail
            label="Latest version"
            value={latest ? latest.set_version : EMPTY}
          />
          <Detail label="Versions" value={String(versions.length)} />
          <Detail
            label="Last published on"
            value={formatDate(latest?.published_at)}
          />
        </dl>

        <div className="border-t pt-5">
          <h2 className="mb-3 text-lg font-semibold">Versions</h2>
          <MappingSetVersionsTable versions={versions} />
        </div>
      </div>
    </div>
  );
}
