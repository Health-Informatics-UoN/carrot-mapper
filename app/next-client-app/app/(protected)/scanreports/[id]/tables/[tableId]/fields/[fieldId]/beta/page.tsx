import {
  getScanReportField,
  getScanReportPermissions,
  getScanReportTable,
  getScanReportValuesV3,
  getTableFieldMappings,
} from "@/api/scanreports";
import { objToQuery } from "@/lib/client-utils";
import { columns, readOnlyColumns } from "../columns";
import { ConceptDataTableV3 } from "@/components/concepts/ConceptDataTableV3";
import { TableBreadcrumbs } from "@/components/scanreports/TableBreadcrumbs";
import { ConceptDataFilter } from "@/components/concepts/ConceptDataFilter";
import { ColumnUseNotice } from "@/components/scanreports/ColumnUseNotice";
import { isNoteRole } from "@/constants/note-fields";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

interface ScanReportsValueProps {
  params: Promise<{
    id: string;
    tableId: string;
    fieldId: string;
  }>;
  searchParams?: Promise<FilterParameters>;
}

export default async function ScanReportsValue(props: ScanReportsValueProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;

  const { id, tableId, fieldId } = params;

  const defaultPageSize = 20;
  const defaultParams = {
    page_size: defaultPageSize,
  };
  const combinedParams = { ...defaultParams, ...searchParams };
  const query = objToQuery(combinedParams);
  const [permissions, table, field, scanReportsValues] = await Promise.all([
    getScanReportPermissions(id),
    getScanReportTable(id, tableId),
    getScanReportField(id, tableId, fieldId),
    getScanReportValuesV3(id, tableId, fieldId, query),
  ]);

  const filter = <ConceptDataFilter showUnmappedFilter />;

  const canEdit =
    permissions.permissions.includes("CanEdit") ||
    permissions.permissions.includes("CanAdmin");

  const breadcrumbs = await TableBreadcrumbs({
    id,
    tableId,
    fieldId,
    tableName: table.name,
    fieldName: field.name,
    variant: "field",
  });

  // On note and note_nlp tables, what the column is used for decides whether its
  // values can be mapped
  const noteTable = isNoteRole(table.table_role);
  const fieldMappings = noteTable
    ? await getTableFieldMappings(id, tableId)
    : null;
  const column = fieldMappings?.columns.find(
    ({ id: columnId }) => columnId.toString() === fieldId,
  );
  const canMap = !noteTable || !!column?.takes_concepts;

  return (
    <div>
      <div className="flex justify-between items-center">
        {breadcrumbs}
        <Button variant="link" asChild>
          <Link href={`/scanreports/${id}/tables/${tableId}/fields/${fieldId}`}>
            Back to old experience <ArrowLeft className="text-carrot-brand" />
          </Link>
        </Button>
      </div>
      {column && fieldMappings && (
        <ColumnUseNotice
          scanReportId={id}
          table={table}
          column={column}
          fieldMappings={fieldMappings}
        />
      )}
      <div>
        <ConceptDataTableV3
          count={scanReportsValues.count}
          canEdit={canEdit}
          scanReportsData={scanReportsValues.results}
          defaultPageSize={defaultPageSize}
          columns={canMap ? columns : readOnlyColumns}
          tableId={tableId}
          scanReportId={id}
          Filter={filter}
        />
      </div>
    </div>
  );
}
