import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CircleDot,
  ExternalLink,
  Home,
  Layers,
  Link as LinkIcon,
  Target,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import {
  athenaUrl,
  conceptId,
  formatDate,
  formatDateTime,
  justificationLabel,
  objectVocabularyVersion,
  orDash,
  predicateLabel,
  subjectVocabularyVersion,
  termLabel,
  vocabulary,
} from "@/lib/registry/format";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import type { Mapping, MappingSetDetail } from "@/types/mapping-registry";
import { CurieMap } from "./curie-map";
import { Detail } from "./detail";
import { LicenseLink } from "./license-link";
import { BackToResultsLink } from "./back-to-results-link";
import { NewerVersionAlert } from "./newer-version-alert";
import { Section, optional, slotValue } from "./mapping-details-helpers";

export function MappingDetails({
  mapping,
  parentSet,
  newerVersion,
  curieMap,
}: {
  mapping: Mapping;
  parentSet?: MappingSetDetail;
  /** The set's latest version, when this mapping is from an older one. */
  newerVersion?: MappingSetDetail;
  /** The mapping set's SSSOM curie_map. */
  curieMap?: Record<string, string>;
}) {
  const { subject, object } = mapping;
  const negated = mapping.predicate_modifier === "Not";
  const athenaHref = athenaUrl(object);
  // Under Subject and Object instead (mappings imported before these slots had
  // their own columns still have them here).
  const extraMetadata = Object.entries(mapping.extra_metadata)
    .filter(
      ([slot]) =>
        slot !== "object_source_version" && slot !== "subject_source_version",
    )
    .map(([slot, value]): [string, string] => [slot, slotValue(value)]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 py-6">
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
          <NewerVersionAlert mapping={mapping} newerVersion={newerVersion} />
        )}
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
            {/* Subject */}
            <div className="flex-1">
              <p className="text-xs font-medium text-muted-foreground">
                Subject
              </p>
              <h1 className="mt-1 text-lg font-semibold">
                {termLabel(subject)}
              </h1>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                {subject.canonical_iri}
              </p>
            </div>
            {/* Predicate */}
            <div className="flex shrink-0 flex-col items-center gap-1 self-center text-center sm:w-36">
              <div
                aria-hidden="true"
                className="flex size-10 items-center justify-center rounded-full border border-primary/20 bg-primary/5 text-primary shadow-sm"
              >
                <ArrowDown className="size-4 sm:hidden" />
                <ArrowRight className="hidden size-5 sm:block" />
              </div>
              <p
                className={`text-sm font-medium ${negated ? "text-destructive" : ""}`}
              >
                {predicateLabel(mapping)}
              </p>
              <p className="break-all font-mono text-xs text-muted-foreground">
                {negated && "Not "}
                {mapping.predicate}
              </p>
            </div>
            {/* Object */}
            <div className="flex-1">
              <p className="text-xs font-medium text-muted-foreground">
                Object
              </p>
              <p className="mt-1 text-lg font-semibold">{termLabel(object)}</p>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                {object.canonical_iri}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {[vocabulary(mapping), object.category]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
        </div>

        <Section title="Subject" icon={<CircleDot className="size-4" />}>
          <Detail
            label="Label"
            value={termLabel(subject)}
            hint={subject.canonical_iri}
          />
          {optional([
            ["Source field in Carrot Mapper", subject.ext_source_field],
            ["Source value in Carrot Mapper", subject.ext_source_value],
            // a code in a vocabulary (e.g. ICD10:Z99.1), not a Carrot field/value
            ["Vocabulary", subject.ext_term_level ? "" : subject.prefix],
            ["Vocabulary version", subjectVocabularyVersion(mapping)],
            ["Type", subject.type],
            ["Category", subject.category],
          ])}
        </Section>

        <Section title="Mapping" icon={<LinkIcon className="size-4" />}>
          <Detail
            label="Predicate"
            value={predicateLabel(mapping)}
            hint={mapping.predicate}
          />
          <Detail
            label="Justification"
            value={justificationLabel(mapping)}
            hint={mapping.mapping_justification}
          />
          {optional([
            ["Mapping date", formatDate(mapping.mapping_date)],
            [
              "Cardinality",
              mapping.mapping_cardinality != null
                ? mapping.mapping_cardinality
                : "",
            ],
            [
              "Confidence",
              mapping.confidence != null ? String(mapping.confidence) : "",
            ],
            ["Author IDs", mapping.author_ids.join("|")],
            ["Author labels", mapping.author_labels.join("|")],
            ["Creator IDs", mapping.creator_ids.join("|")],
            ["Creator labels", mapping.creator_labels.join("|")],
            ["Publication date", formatDate(mapping.publication_date)],
            ["Mapping source", mapping.mapping_source],
            ["Mapping provider", mapping.mapping_provider],
            ["Comment", mapping.comment],
          ])}
        </Section>

        <Section title="Object" icon={<Target className="size-4" />}>
          <Detail
            label="Label"
            value={termLabel(object)}
            hint={object.canonical_iri}
          />
          {athenaHref && (
            <Detail
              label="OMOP concept ID"
              value={
                <a
                  href={athenaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                >
                  {conceptId(object)}
                  <ExternalLink className="size-3" />
                </a>
              }
            />
          )}

          <Detail label="OMOP vocabulary" value={vocabulary(mapping)} />
          <Detail label="Category" value={orDash(object.category)} />
          {optional([["Type", object.type]])}
          <Detail
            label="Object source version"
            value={orDash(objectVocabularyVersion(mapping))}
          />
        </Section>

        {extraMetadata.length > 0 && (
          <Section title="Additional SSSOM metadata">
            {extraMetadata.map(([slot, value]) => (
              <Detail key={slot} label={slot} value={value} />
            ))}
          </Section>
        )}

        <div className="border-t pt-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Layers className="size-4" />
              <h2 className="text-lg font-semibold">Mapping set</h2>
            </div>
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
                View mapping set
                <ArrowRight className="size-4" />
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
              value={<LicenseLink license={mapping.mapping_set.license} />}
            />
            <Detail
              label="Published on"
              value={formatDateTime(mapping.mapping_set.published_at)}
            />
            <Detail
              label="Mapping set ID"
              value={mapping.mapping_set.set_uri}
            />
            <CurieMap curieMap={curieMap} />
          </dl>
        </div>
      </div>
    </div>
  );
}
