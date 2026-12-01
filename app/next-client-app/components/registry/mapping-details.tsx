import Link from "next/link";
import { Fragment, type ReactNode } from "react";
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
  EMPTY,
  conceptId,
  formatDate,
  justificationLabel,
  listOrDash,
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</dl>
    </div>
  );
}

/** Details that are only worth a row when they have a value. */
function optional(details: [label: string, value: string][]) {
  return details
    .filter(([, value]) => value)
    .map(([label, value]) => (
      <Detail key={label} label={label} value={value} />
    ));
}

const slotValue = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value);

/** The mapping as SSSOM slot/value pairs, leaving out empty slots. */
function sssomRecord(mapping: Mapping): [string, string][] {
  const { subject, object } = mapping;
  const slots: [string, unknown][] = [
    ["subject_id", subject.canonical_iri],
    ["subject_label", subject.label],
    ["subject_type", subject.type],
    ["subject_category", subject.category],
    ["predicate_id", mapping.predicate],
    ["predicate_modifier", mapping.predicate_modifier],
    ["object_id", object.canonical_iri],
    ["object_label", object.label],
    ["object_type", object.type],
    ["object_category", object.category],
    ["mapping_justification", mapping.mapping_justification],
    ["mapping_cardinality", mapping.mapping_cardinality],
    ["confidence", mapping.confidence],
    ["author_id", mapping.author_ids.join("|")],
    ["author_label", mapping.author_labels.join("|")],
    ["creator_id", mapping.creator_ids.join("|")],
    ["creator_label", mapping.creator_labels.join("|")],
    ["reviewer_id", mapping.reviewer_ids.join("|")],
    ["mapping_date", mapping.mapping_date],
    ["publication_date", mapping.publication_date],
    ["mapping_source", mapping.mapping_source],
    ["mapping_provider", mapping.mapping_provider],
    ["comment", mapping.comment],
    ["other", mapping.other],
    ["ext_source_field", subject.ext_source_field],
    ["ext_source_value", subject.ext_source_value],
    ["ext_term_level", subject.ext_term_level],
    ...Object.entries(mapping.extra_metadata),
  ];
  return slots
    .filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    )
    .map(([slot, value]) => [slot, slotValue(value)]);
}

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
  const { subject, object } = mapping;
  const negated = mapping.predicate_modifier === "Not";
  // Shown in its own section; object_source_version is already under Object.
  const extraMetadata = Object.entries(mapping.extra_metadata)
    .filter(([slot]) => slot !== "object_source_version")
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

        <Section title="Mapping">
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
          <Detail
            label="Cardinality"
            value={orDash(mapping.mapping_cardinality)}
          />
          <Detail
            label="Confidence"
            value={
              mapping.confidence != null ? String(mapping.confidence) : EMPTY
            }
          />
          <Detail
            label="Mapping date"
            value={formatDate(mapping.mapping_date)}
          />
          <Detail
            label="Authors"
            value={listOrDash(mapping.author_ids, mapping.author_labels)}
          />
          {optional([
            [
              "Creators",
              mapping.creator_ids.length
                ? listOrDash(mapping.creator_ids, mapping.creator_labels)
                : "",
            ],
            [
              "Reviewers",
              mapping.reviewer_ids.length
                ? listOrDash(mapping.reviewer_ids)
                : "",
            ],
            ["Publication date", mapping.publication_date ?? ""],
            ["Mapping source", mapping.mapping_source],
            ["Mapping provider", mapping.mapping_provider],
            ["Comment", mapping.comment],
          ])}
        </Section>

        <Section title="Subject">
          <Detail
            label="Label"
            value={termLabel(subject)}
            hint={subject.canonical_iri}
          />
          {optional([
            ["Source field", subject.ext_source_field],
            ["Source value", subject.ext_source_value],
            [
              "Term level",
              subject.ext_term_level
                ? subject.ext_term_level.toLowerCase()
                : "",
            ],
            ["Type", subject.type],
            ["Category", subject.category],
          ])}
        </Section>

        <Section title="Object">
          <Detail
            label="Label"
            value={termLabel(object)}
            hint={object.canonical_iri}
          />
          <Detail label="OMOP concept ID" value={conceptId(object)} />
          <Detail
            label="OMOP vocabulary"
            value={vocabulary(mapping)}
            hint={mapping.other}
          />
          <Detail label="Domain" value={orDash(object.category)} />
          {optional([["Type", object.type]])}
          <Detail
            label="Vocabulary version"
            value={vocabularyVersion(mapping)}
          />
        </Section>

        {extraMetadata.length > 0 && (
          <Section title="Additional SSSOM metadata">
            {extraMetadata.map(([slot, value]) => (
              <Detail key={slot} label={slot} value={value} />
            ))}
          </Section>
        )}

        <details className="rounded-lg border px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">
            SSSOM record
          </summary>
          <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 font-mono text-xs">
            {sssomRecord(mapping).map(([slot, value]) => (
              <Fragment key={slot}>
                <dt className="text-muted-foreground">{slot}</dt>
                <dd className="break-all">{value}</dd>
              </Fragment>
            ))}
          </dl>
        </details>

        <div className="border-t pt-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold">Mapping set</h2>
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
            <Detail
              label="Published on"
              value={formatDate(mapping.mapping_set.published_at)}
            />
            <Detail
              label="Mapping set ID"
              value={mapping.mapping_set.set_uri}
            />
          </dl>
        </div>
      </div>
    </div>
  );
}
