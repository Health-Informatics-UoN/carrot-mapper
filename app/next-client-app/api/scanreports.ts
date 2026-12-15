"use server";
import { revalidatePath } from "next/cache";
import request from "@/lib/api/request";
import { redirect } from "next/navigation";
import { fetchAllPages } from "@/lib/api/utils";

const fetchKeys = {
  index: (filter?: string) =>
    filter ? `v2/scanreports/?${filter}` : "v2/scanreports/",
  get: (id: string | number) => `v2/scanreports/${id}/`,
  permissions: (id: string) => `v2/scanreports/${id}/permissions/`,
  table: (scanReportId: string | number, tableId: string | number) =>
    `v2/scanreports/${scanReportId}/tables/${tableId}/`,
  tableFieldMappings: (
    scanReportId: string | number,
    tableId: string | number,
  ) => `v2/scanreports/${scanReportId}/tables/${tableId}/field-mappings/`,
  columnUses: (
    scanReportId: string | number,
    tableId: string | number,
    fieldId: number,
  ) =>
    `v2/scanreports/${scanReportId}/tables/${tableId}/fields/${fieldId}/uses/`,
  noteTables: (scanReportId: string | number) =>
    `v2/scanreports/${scanReportId}/note-tables/`,
  tableNlpSettings: (scanReportId: string | number, tableId: string | number) =>
    `v2/scanreports/${scanReportId}/tables/${tableId}/nlp-settings/`,
  tables: (scanReportId: string, filter?: string) =>
    `v2/scanreports/${scanReportId}/tables/?${filter}`,
  jobs: (scanReportId: string | number, stage?: string) =>
    stage
      ? `v2/scanreports/${scanReportId}/jobs/?stage=${stage}`
      : `v2/scanreports/${scanReportId}/jobs/`,
  field: (
    scanReportId: string | number,
    tableId: string | number,
    fieldId: string | number | undefined,
  ) => `v2/scanreports/${scanReportId}/tables/${tableId}/fields/${fieldId}/`,
  fields: (scanReportId: string, tableId: string, filter?: string) =>
    `v2/scanreports/${scanReportId}/tables/${tableId}/fields/?${filter}`,

  fieldsV3: (scanReportId: string, tableId: string, filter?: string) =>
    `v3/scanreports/${scanReportId}/tables/${tableId}/fields/?${filter}`,
  valuesV3: (
    scanReportId: string,
    tableId: string,
    fieldId: string,
    filter?: string,
  ) =>
    `v3/scanreports/${scanReportId}/tables/${tableId}/fields/${fieldId}/values/?${filter}`,
};

export async function getScanReports(
  filter: string | undefined,
): Promise<PaginatedResponse<ScanReport>> {
  try {
    return await request<PaginatedResponse<ScanReport>>(
      fetchKeys.index(filter),
    );
  } catch (error) {
    console.warn("Failed to fetch data.");
    return { count: 0, next: null, previous: null, results: [] };
  }
}

export async function createScanReport(data: FormData) {
  try {
    await request(fetchKeys.index(), {
      method: "POST",
      body: data,
    });
  } catch (error: any) {
    // Only return a response when there is an error
    return { errorMessage: error.message };
  }
  redirect(`/scanreports/`);
}

export async function getScanReport(id: string): Promise<ScanReport | null> {
  try {
    return await request<ScanReport>(fetchKeys.get(id));
  } catch (error) {
    console.warn("Failed to fetch data.");
    return null;
  }
}

// Most uploads followed at once; a list page shows 30 reports.
const MAX_UPLOAD_STATUS_IDS = 50;

/**
 * The upload status of each of the given Scan Reports, for following
 * uploads in progress. Returns only the status fields, so polling sends the
 * browser no more than it needs. Reports that couldn't be loaded are left
 * out.
 */
export async function getScanReportUploadStatuses(
  ids: number[],
): Promise<ScanReportUploadStatus[]> {
  const reports = await Promise.all(
    ids
      .slice(0, MAX_UPLOAD_STATUS_IDS)
      .map((id) => getScanReport(String(id))),
  );
  return reports
    .filter((report): report is ScanReport => report !== null)
    .map(({ id, upload_status, upload_status_details }) => ({
      id,
      upload_status,
      upload_status_details,
    }));
}

export async function updateScanReport(
  id: number,
  data: {},
  needRedirect?: boolean,
) {
  try {
    await request(fetchKeys.get(id), {
      method: "PATCH",
      headers: {
        "Content-type": "application/json",
      },
      body: JSON.stringify(data),
    });
    revalidatePath("/scanreports/");
  } catch (error: any) {
    // Only return a response when there is an error
    return { errorMessage: error.message };
  }
  if (needRedirect) {
    redirect(`/scanreports/${id}`);
  }
}

export async function deleteScanReport(id: number) {
  try {
    await request(fetchKeys.get(id), {
      method: "DELETE",
      headers: {
        "Content-type": "application/json",
      },
    });
    revalidatePath("/scanreports/");
  } catch (error: any) {
    return { errorMessage: error.message };
  }
}

/**
 * Get the current users permissions for a Scan Report.
 * @param id The Id of the Scan Report
 * @returns A object with a list of the users permissions.
 */
export async function getScanReportPermissions(
  id: string,
): Promise<PermissionsResponse> {
  try {
    return await request<PermissionsResponse>(fetchKeys.permissions(id));
  } catch (error) {
    console.warn("Failed to fetch data.");
    return { permissions: [] };
  }
}

export async function getScanReportTable(
  scanReportId: string,
  tableId: string,
): Promise<ScanReportTable> {
  try {
    return await request<ScanReportTable>(
      fetchKeys.table(scanReportId, tableId),
    );
  } catch (error) {
    console.warn("Failed to fetch data.");
    return {
      id: 0,
      name: "",
      scan_report: 0,
      person_id: null,
      created_at: new Date(),
      updated_at: new Date(),
      date_event: null,
      permissions: [],
      jobs: [],
      trigger_reuse: true,
      table_role: "standard",
      type_concept: null,
    };
  }
}

export async function getJobs(
  scanReportId: string,
  stage?: string,
): Promise<Job[] | null> {
  try {
    return await request<Job[] | null>(fetchKeys.jobs(scanReportId, stage));
  } catch (error) {
    console.warn("Failed to fetch jobs data.");
    return null;
  }
}

export async function updateScanReportTable(
  scanReportId: string | number,
  tableId: string | number,
  data: {},
) {
  try {
    await request(fetchKeys.table(scanReportId, tableId), {
      method: "PATCH",
      headers: {
        "Content-type": "application/json",
      },
      body: JSON.stringify(data),
    });
    revalidatePath(`/scanreports/${scanReportId}/`);
  } catch (error: any) {
    return { errorMessage: error.message };
  }
}

export async function getNoteTables(
  scanReportId: string | number,
): Promise<NoteTableSummary[]> {
  try {
    return await request<NoteTableSummary[]>(
      fetchKeys.noteTables(scanReportId),
    );
  } catch (error) {
    console.warn("Failed to fetch note tables.");
    return [];
  }
}

// What a note / note_nlp table's columns are used for, and its fixed values
export async function getTableFieldMappings(
  scanReportId: string | number,
  tableId: string | number,
): Promise<TableFieldMappings | null> {
  try {
    return await request<TableFieldMappings>(
      fetchKeys.tableFieldMappings(scanReportId, tableId),
    );
  } catch (error) {
    console.warn("Failed to fetch table field mappings.");
    return null;
  }
}

export async function updateColumnUses(
  scanReportId: string | number,
  tableId: string | number,
  fieldId: number,
  uses: ColumnUsesInput,
): Promise<{ errorMessage?: string }> {
  try {
    await request(fetchKeys.columnUses(scanReportId, tableId, fieldId), {
      method: "PUT",
      headers: { "Content-type": "application/json" },
      body: JSON.stringify(uses),
    });
    revalidatePath(`/scanreports/${scanReportId}/tables/${tableId}`, "layout");
    return {};
  } catch (error: any) {
    return { errorMessage: error.message };
  }
}

export async function updateFixedValues(
  scanReportId: string | number,
  tableId: string | number,
  values: FixedValueInput[],
): Promise<{ errorMessage?: string }> {
  try {
    await request(fetchKeys.tableFieldMappings(scanReportId, tableId), {
      method: "PATCH",
      headers: { "Content-type": "application/json" },
      body: JSON.stringify(values),
    });
    revalidatePath(`/scanreports/${scanReportId}/tables/${tableId}`, "layout");
    return {};
  } catch (error: any) {
    return { errorMessage: error.message };
  }
}

export async function getTableNlpSettings(
  scanReportId: string | number,
  tableId: string | number,
): Promise<NlpSettings | null> {
  try {
    return await request<NlpSettings>(
      fetchKeys.tableNlpSettings(scanReportId, tableId),
    );
  } catch (error) {
    console.warn("Failed to fetch table NLP settings.");
    return null;
  }
}

export async function updateTableNlpSettings(
  scanReportId: string | number,
  tableId: string | number,
  settings: NlpSettingsInput,
): Promise<{ data?: NlpSettings; errorMessage?: string }> {
  try {
    const data = await request<NlpSettings>(
      fetchKeys.tableNlpSettings(scanReportId, tableId),
      {
        method: "PUT",
        headers: { "Content-type": "application/json" },
        body: JSON.stringify(settings),
      },
    );
    revalidatePath(`/scanreports/${scanReportId}/tables/${tableId}`, "layout");
    return { data };
  } catch (error: any) {
    return { errorMessage: error.message };
  }
}

export async function getScanReportTables(
  scanReportId: string,
  filter: string | undefined,
): Promise<PaginatedResponse<ScanReportTable>> {
  try {
    return await request<PaginatedResponse<ScanReportTable>>(
      fetchKeys.tables(scanReportId, filter),
    );
  } catch (error) {
    console.warn("Failed to fetch data.");
    return { count: 0, next: null, previous: null, results: [] };
  }
}

export async function getScanReportFields(
  scanReportId: string,
  tableId: string,
  filter: string | undefined,
): Promise<PaginatedResponse<ScanReportField>> {
  try {
    return await request<PaginatedResponse<ScanReportField>>(
      fetchKeys.fields(scanReportId, tableId, filter),
    );
  } catch (error) {
    console.warn("Failed to fetch data.");
    return { count: 0, next: null, previous: null, results: [] };
  }
}

export async function getScanReportField(
  scanReportId: string,
  tableId: string,
  fieldId: string | number | undefined,
): Promise<ScanReportField> {
  try {
    return await request<ScanReportField>(
      fetchKeys.field(scanReportId, tableId, fieldId),
    );
  } catch (error) {
    console.warn("Failed to fetch data. Passed ID could be null");
    return {
      id: 0,
      created_at: new Date(),
      updated_at: new Date(),
      name: "",
      description_column: "",
      type_column: "",
      max_length: 0,
      nrows: 0,
      nrows_checked: 0,
      fraction_empty: "",
      nunique_values: 0,
      fraction_unique: "",
      ignore_column: null,
      is_patient_id: false,
      is_ignore: false,
      classification_system: null,
      pass_from_source: false,
      concept_id: 0,
      permissions: [],
      field_description: null,
      scan_report_table: 0,
    };
  }
}

export async function updateScanReportField(
  scanReportId: string | number,
  tableId: string | number,
  fieldId: string,
  data: {},
) {
  try {
    await request(fetchKeys.field(scanReportId, tableId, fieldId), {
      method: "PATCH",
      headers: {
        "Content-type": "application/json",
      },
      body: JSON.stringify(data),
    });
  } catch (error: any) {
    return { errorMessage: error.message };
  }
}

export async function getAllScanReportFields(
  scanReportId: string,
  tableId: string,
  filter: string | undefined,
): Promise<ScanReportField[]> {
  try {
    return await fetchAllPages<ScanReportField>(
      fetchKeys.fields(scanReportId, tableId, filter),
    );
  } catch (error) {
    console.warn("Failed to fetch data.");
    return [];
  }
}

export async function getScanReportValuesV3(
  scanReportId: string,
  tableId: string,
  fieldId: string,
  filter: string | undefined,
): Promise<PaginatedResponse<ScanReportValueV3>> {
  try {
    return await request<PaginatedResponse<ScanReportValueV3>>(
      fetchKeys.valuesV3(scanReportId, tableId, fieldId, filter),
    );
  } catch (error) {
    console.error(
      "Failed to fetch values for scan report %s, table %s, field %s:",
      scanReportId,
      tableId,
      fieldId,
      error,
    );
    return { count: 0, next: null, previous: null, results: [] };
  }
}

export async function getScanReportFieldsV3(
  scanReportId: string,
  tableId: string,
  filter: string | undefined,
): Promise<PaginatedResponse<ScanReportFieldV3>> {
  try {
    return await request<PaginatedResponse<ScanReportFieldV3>>(
      fetchKeys.fieldsV3(scanReportId, tableId, filter),
    );
  } catch (error) {
    console.warn("Failed to fetch data.");
    return { count: 0, next: null, previous: null, results: [] };
  }
}
