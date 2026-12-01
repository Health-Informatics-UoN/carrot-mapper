"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RegistryHero } from "./registry-hero";
import { RegistryLandingActions } from "./registry-landing-actions";
import { RegistrySearchBar } from "./registry-search-bar";
import { DEFAULT_SEARCH_FIELD } from "@/constants/mapping-registry";
import type { SearchField } from "@/types/mapping-registry";

export function RegistryLandingPage() {
  const router = useRouter();
  const [field, setField] = useState<SearchField>(DEFAULT_SEARCH_FIELD);
  const [query, setQuery] = useState("");

  function submitSearch() {
    const params = new URLSearchParams();
    const trimmed = query.trim();
    if (trimmed) params.set("q", trimmed);
    if (field !== DEFAULT_SEARCH_FIELD) params.set("field", field);
    const search = params.toString();
    router.push(`/registry/mappings${search ? `?${search}` : ""}`);
  }

  return (
    <div className="relative flex w-full flex-1 flex-col pb-3">
      <div className="mx-auto grid w-full max-w-3xl flex-1 grid-rows-[1fr_auto_1fr] py-6">
        <RegistryHero compact={false} />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitSearch();
          }}
        >
          <RegistrySearchBar
            mode="submit"
            view="mappings"
            field={field}
            query={query}
            isLoading={false}
            onFieldChange={setField}
            onQueryChange={setQuery}
          />
        </form>
        <RegistryLandingActions />
      </div>
    </div>
  );
}
