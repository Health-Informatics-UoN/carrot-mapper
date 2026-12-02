import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_SEARCH_FIELD,
  PAGE_SIZE_OPTIONS,
  SEARCH_DEBOUNCE_MS,
  SEARCH_FIELDS_BY_VIEW,
} from "@/constants/mapping-registry";
import { toApiOrdering, toApiSearch } from "@/lib/registry/query";
import type {
  Mapping,
  MappingSet,
  RegistryListParams,
  SearchField,
  View,
} from "@/types/mapping-registry";

/**
 * Fetches a registry list page through the /api/registry Route Handler.
 * Not a server action: those are queued one at a time per client and can't
 * be cancelled, whereas this aborts with `signal` when superseded.
 */
async function fetchRegistryPage<T>(
  resource: "mappings" | "mapping-sets",
  params: RegistryListParams,
  signal: AbortSignal,
): Promise<PaginatedResponse<T>> {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  });
  const res = await fetch(`/api/registry/${resource}?${query}`, { signal });
  if (!res.ok) throw new Error(`Registry search failed (${res.status})`);
  return res.json();
}

export function useRegistrySearch(view: View = "mappings") {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const validFields = SEARCH_FIELDS_BY_VIEW[view].map((field) => field.value);
  const defaultField = DEFAULT_SEARCH_FIELD[view];
  const rawQuery = searchParams.get("q") ?? "";
  const urlField = searchParams.get("field") as SearchField | null;
  const field =
    urlField && validFields.includes(urlField) ? urlField : defaultField;

  const rawPage = Number(searchParams.get("p"));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const rawPageSize = Number(searchParams.get("page_size"));
  const pageSize = PAGE_SIZE_OPTIONS.includes(rawPageSize)
    ? rawPageSize
    : DEFAULT_PAGE_SIZE;

  // Mappings come from each set's latest version unless older ones are asked for.
  const includeOlderVersions = searchParams.get("versions") === "all";

  const ordering = toApiOrdering(searchParams.get("ordering"), view);

  const [inputQuery, setInputQuery] = useState(rawQuery);
  const lastWrittenQueryRef = useRef(rawQuery);

  useEffect(() => {
    if (rawQuery !== lastWrittenQueryRef.current) {
      setInputQuery(rawQuery);
    }
    lastWrittenQueryRef.current = rawQuery;
  }, [rawQuery]);

  const pushUrl = useCallback(
    (
      updates: Record<string, string | number | null>,
      method: "push" | "replace" = "push",
    ) => {
      const params = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, value]) => {
        if (
          value === null ||
          value === "" ||
          (key === "p" && value === 1) ||
          (key === "page_size" && value === DEFAULT_PAGE_SIZE)
        ) {
          params.delete(key);
        } else {
          params.set(key, String(value));
        }
      });
      const queryString = params.toString();
      const url = queryString ? `${pathname}?${queryString}` : pathname;
      if (method === "replace") router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    if (inputQuery.trim() === rawQuery.trim()) return;
    const timer = setTimeout(() => {
      const nextQuery = inputQuery.trim();
      lastWrittenQueryRef.current = nextQuery;
      pushUrl({ q: nextQuery || null, p: 1 }, "replace");
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [inputQuery, rawQuery, pushUrl]);

  const activeQuery = rawQuery.trim();

  const [results, setResults] = useState<{
    key: string;
    mappings: Mapping[];
    mappingSets: MappingSet[];
    total: number;
  } | null>(null);

  // Everything that determines the API request; a change triggers a fetch.
  const requestKey = JSON.stringify({
    view,
    field,
    q: activeQuery,
    page,
    pageSize,
    ordering,
    includeOlderVersions,
  });

  useEffect(() => {
    const controller = new AbortController();
    const params = {
      ...toApiSearch(field, activeQuery),
      p: page,
      page_size: pageSize,
      ordering,
      // Mapping sets list their latest version; mappings come from each
      // set's latest version unless older ones are asked for.
      latest: view === "sets" || !includeOlderVersions ? "true" : undefined,
    };
    const load =
      view === "mappings"
        ? fetchRegistryPage<Mapping>(
            "mappings",
            params,
            controller.signal,
          ).then((res) => ({
            mappings: res.results,
            mappingSets: [],
            total: res.count,
          }))
        : fetchRegistryPage<MappingSet>(
            "mapping-sets",
            params,
            controller.signal,
          ).then((res) => ({
            mappings: [],
            mappingSets: res.results,
            total: res.count,
          }));
    load
      .catch(() => ({ mappings: [], mappingSets: [], total: 0 }))
      .then((data) => {
        // A superseded request is aborted; never show its (empty) result.
        if (!controller.signal.aborted) {
          setResults({ key: requestKey, ...data });
        }
      });
    // Cancel the in-flight request when the inputs change or on unmount.
    return () => controller.abort();
    // requestKey captures every input used above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const isFetching = results?.key !== requestKey;
  const isLoading = inputQuery.trim() !== rawQuery.trim() || isFetching;
  const mappings = results?.mappings ?? [];
  const mappingSets = results?.mappingSets ?? [];
  const total = results?.total ?? 0;

  function changeField(nextField: SearchField) {
    pushUrl({
      field: nextField === defaultField ? null : nextField,
      p: 1,
    });
  }
  function changeQuery(nextQuery: string) {
    setInputQuery(nextQuery);
  }
  function changeIncludeOlderVersions(include: boolean) {
    pushUrl({ versions: include ? "all" : null, p: 1 });
  }
  return {
    view,
    field,
    query: inputQuery,
    page,
    pageSize,
    includeOlderVersions,
    isLoading,
    mappings,
    mappingSets,
    total,
    changeField,
    changeQuery,
    changeIncludeOlderVersions,
  };
}

export type RegistrySearch = ReturnType<typeof useRegistrySearch>;
