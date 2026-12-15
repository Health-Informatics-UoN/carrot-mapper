"use server";

import request from "@/lib/api/request";
import { fetchAllPages } from "@/lib/api/utils";

const fetchKeys = {
  list: (filter?: string) =>
    filter ? `v2/omop/vocabularies/?${filter}` : "v2/omop/vocabularies/",
};

export async function getVocabulariesList(
  filter?: string | undefined,
): Promise<PaginatedResponse<Vocabulary>> {
  try {
    return await request<Vocabulary>(fetchKeys.list(filter));
  } catch (error) {
    console.warn("Failed to fetch data.");
    return { count: 0, next: null, previous: null, results: [] };
  }
}

// Every vocabulary loaded in Mapper. fetchAllPages follows the API's pages until
// there's no next one, so none are skipped; 50 is the API's largest page size,
// which keeps the number of requests down.
export async function getAllVocabularies(): Promise<Vocabulary[]> {
  try {
    return await fetchAllPages<Vocabulary>(fetchKeys.list("page_size=50"));
  } catch (error) {
    console.warn("Failed to fetch vocabularies.");
    return [];
  }
}
