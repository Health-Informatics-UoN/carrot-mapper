import { useMemo } from "react";
import { AlertTriangle, ArrowRight, RotateCw, Search } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Mapping, MappingSet, View } from "@/types/mapping-registry";
import { getMappingColumns } from "./mapping-columns";
import { getMappingSetColumns } from "./mapping-set-columns";
import { RegistryResultsLoading } from "./registry-results-loading";
import Link from "next/link";

type RegistryResultsProps = {
  view: View;
  query: string;
  isLoading: boolean;
  /** Current page of mappings. */
  mappings: Mapping[];
  /** Current page of mapping sets. */
  mappingSets: MappingSet[];
  /** Total matching records across all pages, for the active view. */
  total: number;
  /** Why the search failed, if it did; shown instead of an empty result. */
  error: string | null;
  onRetry: () => void;
  /** Whether mappings from older mapping set versions are listed too. */
  includeOlderVersions: boolean;
  onIncludeOlderVersionsChange: (include: boolean) => void;
  onBrowse: (view: View) => void;
};

export function RegistryResults({
  view,
  query,
  isLoading,
  mappings,
  mappingSets,
  total,
  error,
  onRetry,
  includeOlderVersions,
  onIncludeOlderVersionsChange,
  onBrowse,
}: RegistryResultsProps) {
  const mappingColumns = useMemo(() => getMappingColumns(), []);
  const mappingSetColumns = useMemo(() => getMappingSetColumns(), []);

  const trimmedQuery = query.trim();
  const isMappings = view === "mappings";
  const noun = isMappings ? "published mapping" : "published mapping set";

  return (
    <section
      className={`mx-auto w-full max-w-7xl pb-6 ${!isMappings ? "space-y-4" : ""}`}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-end justify-between w-full">
          <div>
            <h2 className="text-2xl font-semibold">
              {isMappings ? "Mappings" : "Mapping sets"}
            </h2>

            <p className="mt-1 text-sm text-muted-foreground">
              {isLoading
                ? "Searching..."
                : error
                  ? "Results unavailable"
                  : `${total} ${noun}${total === 1 ? "" : "s"}`}
              {trimmedQuery && !isLoading && !error
                ? ` for “${trimmedQuery}”`
                : ""}
              {isMappings && !isLoading && !error && !includeOlderVersions
                ? " in the latest set versions"
                : ""}
            </p>
          </div>
          <div>
            <Button variant="outline" size="sm" asChild>
              <Link
                href={`/registry/${isMappings ? "mapping-sets" : "mappings"}`}
              >
                Browse all {isMappings ? "mapping sets" : "mappings"}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
        {isMappings && (
          <div className="flex items-center gap-2">
            <Switch
              id="include-older-versions"
              checked={includeOlderVersions}
              onCheckedChange={onIncludeOlderVersionsChange}
            />
            <Label htmlFor="include-older-versions" className="text-sm">
              Include older set versions
            </Label>
          </div>
        )}
      </div>

      {isLoading ? (
        <RegistryResultsLoading />
      ) : error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 px-6 py-12 text-center"
        >
          <AlertTriangle className="mx-auto mb-3 size-9 text-destructive" />
          <h3 className="font-semibold">Something went wrong</h3>
          <p className="mt-2 text-sm text-muted-foreground">{error}</p>
          <Button className="mt-4" variant="outline" onClick={onRetry}>
            <RotateCw className="size-4" /> Try again
          </Button>
        </div>
      ) : total > 0 ? (
        <>
          {isMappings ? (
            <DataTable
              key="mappings"
              columns={mappingColumns}
              data={mappings}
              count={total}
              paginated
            />
          ) : (
            <DataTable
              key="sets"
              columns={mappingSetColumns}
              data={mappingSets}
              count={total}
              paginated
            />
          )}
        </>
      ) : (
        <div className="rounded-lg border border-dashed px-6 py-12 text-center">
          <Search className="mx-auto mb-3 size-9 text-muted-foreground" />
          <h3 className="font-semibold">
            No matching {isMappings ? "mappings" : "mapping sets"}
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Try a different search term or search field.
          </p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => onBrowse(view)}
          >
            Browse all {isMappings ? "mappings" : "mapping sets"}
          </Button>
        </div>
      )}
    </section>
  );
}
