import { columns } from "./columns";
import {
  getScanReportFieldsV3,
  getScanReportPermissions,
  getScanReportTable,
  getTableFieldMappings,
  getTableNlpSettings,
} from "@/api/scanreports";
import { getAllVocabularies } from "@/api/vocabularies";
import { isNoteRole } from "@/constants/note-fields";
import { NoteTableView } from "@/components/scanreports/NoteTableView";
import { objToQuery } from "@/lib/client-utils";
import { TableBreadcrumbs } from "@/components/scanreports/TableBreadcrumbs";
import { ConceptDataTableV3 } from "@/components/concepts/ConceptDataTableV3";
import { ConceptDataFilter } from "@/components/concepts/ConceptDataFilter";

interface ScanReportsFieldProps {
  params: Promise<{
    id: string;
    tableId: string;
  }>;
  searchParams?: Promise<FilterParameters>;
}

export default async function ScanReportsField(props: ScanReportsFieldProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;

  const { id, tableId } = params;

  const defaultPageSize = 20;
  const defaultParams = {
    page_size: defaultPageSize,
  };
  const combinedParams = { ...defaultParams, ...searchParams };
  const query = objToQuery(combinedParams);
  const [table, scanReportsFields, permissions] = await Promise.all([
    getScanReportTable(id, tableId),
    getScanReportFieldsV3(id, tableId, query),
    getScanReportPermissions(id),
  ]);

  const canEdit = permissions.permissions.includes("CanEdit") ||
  permissions.permissions.includes("CanAdmin");

  const filter = <ConceptDataFilter />;

  const breadcrumbs = await TableBreadcrumbs({
    id,
    tableId,
    tableName: table.name,
    variant: "table",
  });

  // Note and note_nlp tables are mapped by what each column is used for
  if (isNoteRole(table.table_role)) {
    const isNlp = table.table_role === "note_nlp";
    const [fieldMappings, vocabularies, nlpSettings] = await Promise.all([
      getTableFieldMappings(id, tableId),
      isNlp ? getAllVocabularies() : [],
      isNlp ? getTableNlpSettings(id, tableId) : null,
    ]);
    return (
      <div>
        {breadcrumbs}
        {fieldMappings && (nlpSettings || !isNlp) ? (
          <NoteTableView
            scanReportId={id}
            table={table}
            role={table.table_role}
            rows={scanReportsFields.results}
            count={scanReportsFields.count}
            defaultPageSize={defaultPageSize}
            fieldMappings={fieldMappings}
            nlpSettings={nlpSettings}
            vocabularies={vocabularies}
            canEdit={canEdit}
          />
        ) : (
          <p className="text-sm text-destructive">
            What this table&apos;s columns are used for couldn&apos;t be loaded.
            Reload the page to try again.
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      {breadcrumbs}
      <div>
        <ConceptDataTableV3
          count={scanReportsFields.count}
          canEdit={canEdit}
          scanReportsData={scanReportsFields.results}
          defaultPageSize={defaultPageSize}
          columns={columns}
          tableId={tableId}
          scanReportId={id}
          Filter={filter}
        />
      </div>
    </div>
  );
}