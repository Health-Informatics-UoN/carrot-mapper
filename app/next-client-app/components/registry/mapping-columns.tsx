import Link from "next/link";
import type { ColumnDef, HeaderContext } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { Button } from "@/components/ui/button";
import { RESULTS_URL_KEYS } from "@/constants/mapping-registry";
import {
  justificationLabel,
  omopVocabulary,
  orDash,
  predicateLabel,
  termLabel,
} from "@/lib/registry/format";
import type { Mapping } from "@/types/mapping-registry";
import { rememberResultsUrl } from "./back-to-results-link";
import { StackedCell } from "./stacked-cell";

export function getMappingColumns({
  fromMappingSetId,
}: { fromMappingSetId?: string } = {}): ColumnDef<Mapping>[] {
  const sortableHeader = (
    title: string,
    sortName: string,
  ): ColumnDef<Mapping>["header"] =>
    function SortableHeader({ column }: HeaderContext<Mapping, unknown>) {
      return (
        <DataTableColumnHeader
          column={column}
          title={title}
          sortName={sortName}
        />
      );
    };

  const columns: ColumnDef<Mapping>[] = [
    {
      id: "subject__label",
      accessorFn: (mapping) => termLabel(mapping.subject),
      header: sortableHeader("Subject", "subject__label"),
      cell: ({ row }) => {
        const { subject } = row.original;
        return (
          <StackedCell details={[subject.canonical_iri]}>
            <Button
              asChild
              size="sm"
              variant="link"
              className="h-auto p-0 whitespace-normal text-left"
            >
              <Link
                href={
                  fromMappingSetId
                    ? `/registry/mappings/${row.original.id}?fromMappingSet=${encodeURIComponent(fromMappingSetId)}`
                    : `/registry/mappings/${row.original.id}`
                }
                onClick={
                  fromMappingSetId
                    ? undefined
                    : () => rememberResultsUrl(RESULTS_URL_KEYS.mappings)
                }
                aria-label={`View details for ${termLabel(subject)}`}
              >
                {termLabel(subject)}
              </Link>
            </Button>
          </StackedCell>
        );
      },
    },
    {
      id: "predicate_id",
      accessorFn: predicateLabel,
      header: sortableHeader("Predicate", "predicate_id"),
      cell: ({ row }) => (
        <StackedCell
          details={[row.original.predicate, row.original.mapping_cardinality]}
        >
          {predicateLabel(row.original)}
        </StackedCell>
      ),
    },
    {
      id: "object__label",
      accessorFn: (mapping) => termLabel(mapping.object),
      header: sortableHeader("Object", "object__label"),
      cell: ({ row }) => {
        const { object } = row.original;
        return (
          <StackedCell
            details={[
              object.canonical_iri,
              omopVocabulary(row.original),
              object.category,
            ]}
          >
            {termLabel(object)}
          </StackedCell>
        );
      },
    },
    {
      id: "mapping_justification_id",
      accessorFn: justificationLabel,
      header: sortableHeader("Justification", "mapping_justification_id"),
      cell: ({ row }) => {
        const { mapping_justification, confidence } = row.original;
        return (
          <StackedCell
            details={[
              mapping_justification,
              confidence != null ? `confidence ${confidence}` : null,
            ]}
          >
            {justificationLabel(row.original)}
          </StackedCell>
        );
      },
    },
    {
      id: "mapping_set__title",
      accessorFn: (mapping) => mapping.mapping_set.title,
      header: sortableHeader("Mapping set", "mapping_set__title"),
      cell: ({ row }) => {
        const set = row.original.mapping_set;
        return (
          <StackedCell details={[`v${set.set_version}`, orDash(set.publisher)]}>
            {set.title}
          </StackedCell>
        );
      },
    },
  ];

  if (!fromMappingSetId) return columns;
  // Every row of one set version is in the same mapping set.
  return columns.filter((column) => column.id !== "mapping_set__title");
}
