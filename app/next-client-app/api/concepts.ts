"use server";
import request from "@/lib/api/request";
import { revalidatePath } from "next/cache";

const fetchKeys = {
  addConcept: "v2/scanreports/concepts/",
  deleteConcept: (conceptId: number) => `v2/scanreports/concepts/${conceptId}/`,
  scanreportConceptDetail: (
    scanReportId: string,
    tableId: string,
    fieldId: string,
    valueId: string,
    conceptId: string,
  ) =>
    `v3/scanreports/${scanReportId}/tables/${tableId}/fields/${fieldId}/values/${valueId}/concepts/${conceptId}/`,
};

export async function addConcept(data: {}) {
  try {
    await request(fetchKeys.addConcept, {
      method: "POST",
      headers: {
        "Content-type": "application/json",
      },
      body: JSON.stringify(data),
    });
  } catch (error: any) {
    // Only return a response when there is an error
    return { errorMessage: error.message };
  }
}

export async function addConceptV3(
  data: {},
  path: string,
): Promise<ScanReportConceptV3 | { errorMessage: string }> {
  try {
    const response = await request<ScanReportConceptV3>(fetchKeys.addConcept, {
      method: "POST",
      headers: {
        "Content-type": "application/json",
      },
      body: JSON.stringify(data),
    });
    revalidatePath(path);
    return response;
  } catch (error: any) {
    return { errorMessage: error.message };
  }
}

export async function deleteConceptV3(conceptId: number, path: string) {
  await request(fetchKeys.deleteConcept(conceptId), {
    method: "DELETE",
    headers: {
      "Content-type": "application/json",
    },
  });
  revalidatePath(path);
}

export async function getScanReportConceptDetail(
  scanReportId: string,
  tableId: string,
  fieldId: string,
  valueId: string,
  conceptId: string,
): Promise<ScanReportConceptDetailV3> {
  return await request(
    fetchKeys.scanreportConceptDetail(
      scanReportId,
      tableId,
      fieldId,
      valueId,
      conceptId,
    ),
  );
}

export async function updateScanReportConceptDetail(
  scanReportId: string,
  tableId: string,
  fieldId: string,
  valueId: string,
  conceptId: string,
  data: {},
): Promise<ScanReportConceptDetailV3> {
  return await request(
    fetchKeys.scanreportConceptDetail(
      scanReportId,
      tableId,
      fieldId,
      valueId,
      conceptId,
    ),
    {
      method: "PATCH",
      headers: {
        "Content-type": "application/json",
      },
      body: JSON.stringify(data),
    },
  );
}

// Look up one OMOP concept by id, e.g. to show the name of a concept id
// someone typed in. Returns null if there's no such concept, or it isn't in
// the domain / vocabulary given in the filter.
export async function lookupConcept(
  conceptId: number,
  filter: ConceptFilter = {},
): Promise<ConceptSummary | null> {
  const query = new URLSearchParams({ concept_id: conceptId.toString() });
  if (filter.domainId) {
    query.set("domain_id", filter.domainId);
  }
  if (filter.vocabularyId) {
    query.set("vocabulary_id", filter.vocabularyId);
  }
  try {
    const page = await request<PaginatedResponse<ConceptSummary>>(
      `v2/omop/conceptsfilter/?${query}`,
    );
    const concept = page.results[0];
    return concept
      ? { concept_id: concept.concept_id, concept_name: concept.concept_name }
      : null;
  } catch (error) {
    return null;
  }
}
