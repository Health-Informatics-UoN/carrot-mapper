import Link from "next/link";
import { Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import type { MappingSetSeries } from "@/types/mapping-registry";
import { Detail } from "./detail";
import { BackToResultsLink } from "./back-to-results-link";
import { MappingSetVersionsTable } from "./mapping-set-versions-table";

export function MappingSetSeriesDetails({
  series,
}: {
  series: MappingSetSeries;
}) {
  const latest = series.versions[0];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 py-6">
      <div className="flex items-center justify-between">
        <BackToResultsLink
          fallbackHref="/registry/mapping-sets"
          sessionKey={RESULTS_URL_KEYS.mappingSets}
        />
        <Button variant="secondary">
          <Link href="/registry">
            <Home className="size-4" />{" "}
          </Link>
        </Button>
      </div>
      <div className="space-y-5">
        <div className="rounded-lg border p-4">
          <h1 className="text-lg font-semibold">
            Mapping Set: {series.title}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {series.description}
          </p>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Detail label="Published by" value={series.publisher} />
          <Detail
            label="Latest version"
            value={latest ? latest.version : "—"}
          />
          <Detail label="Versions" value={String(series.versions.length)} />
          <Detail
            label="Last published on"
            value={latest ? latest.publishedAt : "—"}
          />
        </dl>

        <div className="border-t pt-5">
          <h2 className="mb-3 text-lg font-semibold">Versions</h2>
          <MappingSetVersionsTable versions={series.versions} />
        </div>
      </div>
    </div>
  );
}
