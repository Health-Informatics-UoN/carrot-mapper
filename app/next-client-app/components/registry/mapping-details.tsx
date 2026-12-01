import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  History,
  Home,
  Layers,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import {
  conceptId,
  formatDate,
  orDash,
  predicateLabel,
  termLabel,
  vocabulary,
  vocabularyVersion,
} from "@/lib/registry/format";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import type { Mapping, MappingSetDetail } from "@/types/mapping-registry";
import { Detail } from "./detail";
import { BackToResultsLink } from "./back-to-results-link";

export function MappingDetails({
  mapping,
  parentSet,
  newerVersion,
}: {
  mapping: Mapping;
  parentSet?: MappingSetDetail;
  /** The set's latest version, when this mapping is from an older one. */
  newerVersion?: MappingSetDetail;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 py-6">
      <div className="flex items-center justify-between">
        {parentSet ? (
          <Link
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            href={mappingSetVersionHref(parentSet.series, parentSet.id)}
          >
            <ArrowLeft className="size-4" /> Back to mapping set{" "}
            {parentSet.title}
          </Link>
        ) : (
          <BackToResultsLink
            fallbackHref="/registry/mappings"
            sessionKey={RESULTS_URL_KEYS.mappings}
          />
        )}
        <Link href="/registry">
          <Button variant="secondary">
            <Home className="size-4" />
          </Button>
        </Link>
      </div>
      <div className="space-y-6">
        {newerVersion && (
          <Alert>
            <History className="size-4" />
            <AlertTitle>From an older version of this mapping set</AlertTitle>
            <AlertDescription>
              <p>
                This mapping was published in v{mapping.mapping_set.set_version}
                . {newerVersion.title} is now at{" "}
                <Link
                  className="font-medium underline underline-offset-4"
                  href={mappingSetVersionHref(
                    newerVersion.series,
                    newerVersion.id,
                  )}
                >
                  v{newerVersion.set_version}
                </Link>
                .
              </p>
            </AlertDescription>
          </Alert>
        )}
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-8">
            <div className="min-w-0 sm:max-w-[40%]">
              <p className="text-xs font-medium text-muted-foreground">
                Source term
              </p>
              <h1 className="mt-1 text-lg font-semibold">
                {termLabel(mapping.subject)}
              </h1>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                {mapping.subject.canonical_iri}
              </p>
            </div>
            <div
              aria-hidden="true"
              className="flex size-10 shrink-0 self-center items-center justify-center rounded-full border border-primary/20 bg-primary/5 text-primary shadow-sm sm:self-auto"
            >
              <ArrowDown className="size-4 sm:hidden" />
              <ArrowRight className="hidden size-5 sm:block" />
            </div>
            <div className="min-w-0 sm:flex-1">
              <p className="text-xs font-medium text-muted-foreground">
                OMOP concept
              </p>
              <p className="mt-1 text-base font-semibold">
                {mapping.object.label || mapping.object.canonical_iri}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                OMOP concept ID: {conceptId(mapping.object)} ·{" "}
                {vocabulary(mapping)}
              </p>
            </div>
          </div>
        </div>

        <div>
          <h2 className="mb-3 text-lg font-semibold">Mapping metadata</h2>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Detail label="Predicate" value={predicateLabel(mapping)} />
            <Detail
              label="Justification"
              value={mapping.mapping_justification}
            />
            <Detail
              label="Vocabulary version"
              value={vocabularyVersion(mapping)}
            />
            <Detail
              label="Published on"
              value={formatDate(mapping.mapping_set.published_at)}
            />
            <Detail
              label="Canonical IRI"
              value={mapping.subject.canonical_iri}
            />
          </dl>
        </div>

        <div className="border-t pt-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold">
              Publication and mapping set
            </h2>
            <Button asChild variant="outline">
              <Link
                href={
                  parentSet
                    ? mappingSetVersionHref(
                        mapping.mapping_set.series,
                        mapping.mapping_set.id,
                      )
                    : `${mappingSetVersionHref(mapping.mapping_set.series, mapping.mapping_set.id)}?fromMapping=${encodeURIComponent(mapping.id)}`
                }
              >
                <Layers className="size-4" /> View mapping set
              </Link>
            </Button>
          </div>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Detail
              label="Published by"
              value={orDash(mapping.mapping_set.publisher)}
            />
            <Detail label="Mapping set" value={mapping.mapping_set.title} />
            <Detail label="Version" value={mapping.mapping_set.set_version} />
            <Detail
              label="License"
              value={orDash(mapping.mapping_set.license)}
            />
          </dl>
        </div>
      </div>
    </div>
  );
}
