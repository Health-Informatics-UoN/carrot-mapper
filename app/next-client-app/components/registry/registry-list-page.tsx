"use client";

import { Suspense } from "react";
import { useRouter } from "next/navigation";
import { useRegistrySearch } from "@/lib/hooks/useRegistrySearch";
import { SEARCH_FIELDS_BY_VIEW } from "@/constants/mapping-registry";
import type { View } from "@/types/mapping-registry";
import { RegistryHero } from "./registry-hero";
import { RegistrySearchBar } from "./registry-search-bar";
import { RegistryResults } from "./registry-results";
import { RegistryLandingActions } from "./registry-landing-actions";

export function RegistryListPage({ view }: { view: View }) {
  const router = useRouter();
  const registry = useRegistrySearch(view);
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col pb-3">
      <div className="mx-auto w-full max-w-3xl pt-4 pb-5">
        <RegistryHero compact />
        <RegistrySearchBar
          fieldOptions={SEARCH_FIELDS_BY_VIEW[view]}
          field={registry.field}
          query={registry.query}
          isLoading={registry.isLoading}
          onFieldChange={registry.changeField}
          onQueryChange={registry.changeQuery}
        />
        <RegistryLandingActions />
      </div>

      <RegistryResults
        view={view}
        query={registry.query}
        isLoading={registry.isLoading}
        mappings={registry.mappings}
        mappingSets={registry.mappingSets}
        total={registry.total}
        includeOlderVersions={registry.includeOlderVersions}
        onIncludeOlderVersionsChange={registry.changeIncludeOlderVersions}
        onBrowse={(nextView) => {
          router.push(
            nextView === "mappings"
              ? "/registry/mappings"
              : "/registry/mapping-sets",
            { scroll: false },
          );
        }}
      />
    </div>
  );
}

export function RegistryListPageWithSuspense({ view }: { view: View }) {
  return (
    <Suspense fallback={null}>
      <RegistryListPage view={view} />
    </Suspense>
  );
}
