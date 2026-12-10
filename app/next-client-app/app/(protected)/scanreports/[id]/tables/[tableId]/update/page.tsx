import {
  getAllScanReportFields,
  getScanReportField,
  getScanReportPermissions,
  getScanReportTable,
} from "@/api/scanreports";
import { lookupConcept } from "@/api/concepts";
import { typeConceptFilter } from "@/constants";
import { objToQuery } from "@/lib/client-utils";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ScanReportTableUpdateForm } from "@/components/scanreports/ScanReportTableUpdateForm";
import { Button } from "@/components/ui/button";
import Link from "next/link";

interface UpdateTableProps {
  params: Promise<{
    id: string;
    tableId: string;
  }>;
}

export default async function UpdateTable(props: UpdateTableProps) {
  const params = await props.params;

  const { id, tableId } = params;

  const defaultPageSize = 50;
  const defaultParams = {
    fields: "name,id",
    page_size: defaultPageSize,
  };
  const combinedParams = { ...defaultParams };
  const query = objToQuery(combinedParams);

  const [scanReportsFields, table, permissions] = await Promise.all([
    getAllScanReportFields(id, tableId, query),
    getScanReportTable(id, tableId),
    getScanReportPermissions(id),
  ]);

  // Check if fields are available first before making the calls
  // Note: We create a fallback field object because the component expects ScanReportField,
  // not null. This is a temporary workaround until we improve the fetching pattern (#795)
  const fallbackField = {
    id: 0,
    name: "",
    created_at: new Date(),
    updated_at: new Date(),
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

  const [personId, dateEvent, typeConcept] = await Promise.all([
    table.person_id?.id
      ? getScanReportField(id, tableId, table.person_id.id)
      : Promise.resolve(fallbackField),
    table.date_event?.id
      ? getScanReportField(id, tableId, table.date_event.id)
      : Promise.resolve(fallbackField),
    table.type_concept
      ? lookupConcept(table.type_concept, typeConceptFilter)
      : Promise.resolve(null),
  ]);

  return (
    <div>
      <Link href={`/scanreports/${id}/tables/${tableId}`}>
        <Button variant={"secondary"} className="mb-3">
          Configure Table: {table.name}
        </Button>
      </Link>
      {(table.date_event === null || table.person_id === null) && (
        <Alert className="max-w-2xl mb-5">
          <AlertCircleIcon />
          <AlertTitle>
            Mapping Rules cannot be generated without Person ID and Date Event
            event being set
          </AlertTitle>
          <AlertDescription>
            <p>
              Once you set these, Mapping Rules will be generated for all
              Concepts currently associated to the table.
            </p>
          </AlertDescription>
        </Alert>
      )}
      <div className="mt-1">
        <ScanReportTableUpdateForm
          scanreportFields={scanReportsFields}
          scanreportTable={table}
          permissions={permissions.permissions}
          personId={personId}
          dateEvent={dateEvent}
          typeConceptName={typeConcept?.concept_name ?? null}
        />
      </div>
    </div>
  );
}
