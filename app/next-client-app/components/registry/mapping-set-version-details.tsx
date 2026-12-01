import Link from "next/link";
import { ArrowLeft, Download, Home } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, orDash, termLabel } from "@/lib/registry/format";
import { mappingSetHref } from "@/lib/registry/urls";
import type { Mapping, MappingSetDetail } from "@/types/mapping-registry";
import { Detail } from "./detail";
import { MappingSetMappingsTable } from "./mapping-set-mappings-table";

export function MappingSetVersionDetails({
  mappingSet,
  isLatest,
  originMapping,
  mappingsPage,
  mappingsTotal,
}: {
  mappingSet: MappingSetDetail;
  isLatest: boolean;
  originMapping?: Mapping;
  /** The current page of this version's mappings. */
  mappingsPage: Mapping[];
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
      <div className="space-y-5">
        <div className="rounded-lg border p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                Mapping Set: {mappingSet.title}
                <span className="text-muted-foreground">
                  v{mappingSet.set_version}
                </span>
                {isLatest && <Badge variant="secondary">Latest</Badge>}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {mappingSet.description}
              </p>
            </div>
            {mappingSet.has_file && (
              <Button asChild variant="outline" size="sm" className="shrink-0">
                <a
                  href={`/api/registry/download/${encodeURIComponent(mappingSet.series)}/${encodeURIComponent(mappingSet.id)}`}
                  download
                >
                  <Download className="size-4" /> Download
                </a>
              </Button>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Detail label="Published by" value={orDash(mappingSet.publisher)} />
          <Detail label="Version" value={mappingSet.set_version} />
          <Detail label="License" value={orDash(mappingSet.license)} />
          <Detail
            label="Published on"
            value={formatDate(mappingSet.published_at)}
          />
          <Detail label="Mappings" value={String(mappingsTotal)} />
        </dl>

        <div className="border-t pt-5">
          <h2 className="mb-3 text-lg font-semibold">
            Mappings in this version
          </h2>
          <MappingSetMappingsTable
            mappingSetId={mappingSet.id}
            mappings={mappingsPage}
            total={mappingsTotal}
          />
        </div>
      </div>
    </div>
  );
}
