import {
  getAllScanReportFields,
  getScanReportField,
  getScanReportPermissions,
  getScanReportTable,
  getTableFieldMappings,
  getTableNlpSettings,
} from "@/api/scanreports";
import { lookupConcept } from "@/api/concepts";
import { typeConceptFilter } from "@/constants";
import { isNoteRole } from "@/constants/note-fields";
import { objToQuery } from "@/lib/client-utils";
import { AlertCircleIcon, TableProperties } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { NlpSettingsForm } from "@/components/scanreports/NlpSettingsForm";
import { NoteFixedValuesForm } from "@/components/scanreports/NoteFixedValuesForm";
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

  const isNoteTable = isNoteRole(table.table_role);

  const [personId, dateEvent, typeConcept, fieldMappings, nlpSettings] =
    await Promise.all([
      table.person_id?.id
        ? getScanReportField(id, tableId, table.person_id.id)
        : Promise.resolve(fallbackField),
      table.date_event?.id
        ? getScanReportField(id, tableId, table.date_event.id)
        : Promise.resolve(fallbackField),
      table.type_concept
        ? lookupConcept(table.type_concept, typeConceptFilter)
        : Promise.resolve(null),
      isNoteTable ? getTableFieldMappings(id, tableId) : Promise.resolve(null),
      table.table_role === "note_nlp"
        ? getTableNlpSettings(id, tableId)
        : Promise.resolve(null),
    ]);

  const canUpdate =
    permissions.permissions.includes("CanEdit") ||
    permissions.permissions.includes("CanAdmin");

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
      {/* Note settings are long, so on wide screens they go beside the form */}
      <div className="mt-1 grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] xl:items-start 2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ScanReportTableUpdateForm
          scanreportFields={scanReportsFields}
          scanreportTable={table}
          permissions={permissions.permissions}
          personId={personId}
          dateEvent={dateEvent}
          typeConceptName={typeConcept?.concept_name ?? null}
        />
        {isNoteTable && (
          <div className="flex flex-col gap-8">
            <Alert className="max-w-4xl">
              <TableProperties />
              <AlertTitle>
                What each column is used for is on the table&apos;s page
              </AlertTitle>
              <AlertDescription>
                <p>
                  This page has the settings that aren&apos;t about one column.{" "}
                  <Link
                    className="underline underline-offset-4"
                    href={`/scanreports/${id}/tables/${tableId}`}
                  >
                    Open the table&apos;s columns
                  </Link>
                </p>
              </AlertDescription>
            </Alert>
            {fieldMappings && (
              <NoteFixedValuesForm
                scanReportId={table.scan_report}
                tableId={table.id}
                role={table.table_role}
                fieldMappings={fieldMappings}
                canUpdate={canUpdate}
              />
            )}
            {nlpSettings && (
              <NlpSettingsForm
                scanReportId={table.scan_report}
                tableId={table.id}
                settings={nlpSettings}
                scanReportFields={scanReportsFields}
                canUpdate={canUpdate}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
