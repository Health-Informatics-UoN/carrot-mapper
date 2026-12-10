"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RegistryHero } from "./registry-hero";
import { RegistryLandingActions } from "./registry-landing-actions";
import { RegistrySearchBar } from "./registry-search-bar";
import {
  DEFAULT_SEARCH_FIELD,
  LANDING_SEARCH_FIELDS,
  REGISTRY_TERMS_PATH,
  SET_SEARCH_FIELDS,
} from "@/constants/mapping-registry";
import type { SearchField } from "@/types/mapping-registry";

export function RegistryLandingPage({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const [field, setField] = useState<SearchField>(
    DEFAULT_SEARCH_FIELD.mappings,
  );
  const [query, setQuery] = useState("");

  function submitSearch() {
    const view = SET_SEARCH_FIELDS.some((option) => option.value === field)
      ? "sets"
      : "mappings";
    const params = new URLSearchParams();
    const trimmed = query.trim();
    if (trimmed) params.set("q", trimmed);
    if (field !== DEFAULT_SEARCH_FIELD[view]) params.set("field", field);
    const search = params.toString();
    const path =
      view === "sets" ? "/registry/mapping-sets" : "/registry/mappings";
    router.push(`${path}${search ? `?${search}` : ""}`);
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
            fieldOptions={LANDING_SEARCH_FIELDS}
            field={field}
            query={query}
            onFieldChange={setField}
            onQueryChange={setQuery}
          />
        </form>
        <RegistryLandingActions signedIn={signedIn} />
      </div>
      <p className="text-center text-xs text-muted-foreground">
        Published mappings are openly licensed. See the{" "}
        <Link
          href={REGISTRY_TERMS_PATH}
          className="underline hover:text-foreground"
        >
          Registry Terms
        </Link>
        .
      </p>
    </div>
  );
}
