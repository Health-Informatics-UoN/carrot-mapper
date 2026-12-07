"use client";

import { Suspense } from "react";
import { useRouter } from "next/navigation";
import { useRegistrySearch } from "@/lib/hooks/useRegistrySearch";
import { SEARCH_FIELDS_BY_VIEW } from "@/constants/mapping-registry";
import type { View } from "@/types/mapping-registry";
import { RegistryHero } from "./registry-hero";
import { RegistrySearchBar } from "./registry-search-bar";
import { RegistryResults } from "./registry-results";

type RegistryListPageProps = {
  view: View;
  /** Signed-in users can narrow mapping sets to their own. */
  signedIn?: boolean;
};

export function RegistryListPage({
  view,
  signedIn = false,
}: RegistryListPageProps) {
  const router = useRouter();
  const registry = useRegistrySearch(view, { canFilterMine: signedIn });
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col pb-3">
      <div className="mx-auto w-full max-w-3xl pt-4 pb-5">
        <RegistryHero compact />
        <RegistrySearchBar
          fieldOptions={SEARCH_FIELDS_BY_VIEW[view]}
          field={registry.field}
          query={registry.query}
          onFieldChange={registry.changeField}
          onQueryChange={registry.changeQuery}
        />
      </div>

      <RegistryResults
        view={view}
        query={registry.query}
        isLoading={registry.isLoading}
        mappings={registry.mappings}
        mappingSets={registry.mappingSets}
        total={registry.total}
        error={registry.error}
        onRetry={registry.retry}
        includeOlderVersions={registry.includeOlderVersions}
        onIncludeOlderVersionsChange={registry.changeIncludeOlderVersions}
        showMineToggle={view === "sets" && signedIn}
        mine={registry.mine}
        onMineChange={registry.changeMine}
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

export function RegistryListPageWithSuspense(props: RegistryListPageProps) {
  return (
    <Suspense fallback={null}>
      <RegistryListPage {...props} />
    </Suspense>
  );
}
