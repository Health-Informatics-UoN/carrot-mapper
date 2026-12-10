"use client";

import { useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { updateFixedValues } from "@/api/scanreports";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NOTE_FIELDS, isNoteRole } from "@/constants/note-fields";
import { ConceptIdInput } from "./ConceptIdInput";

// The fields of a note / note_nlp record that can be the same for every row,
// e.g. the language. The rest come from columns, on the table's page.
export function NoteFixedValuesForm({
  scanReportId,
  tableId,
  role,
  fieldMappings,
  canUpdate,
}: {
  scanReportId: number;
  tableId: number;
  role: TableRole;
  fieldMappings: TableFieldMappings;
  canUpdate: boolean;
}) {
  const specs = fieldMappings.fields.filter((spec) => spec.constant);
  const mappingOf = (field: string) =>
    fieldMappings.mappings.find((mapping) => mapping.omop_field === field);
  const savedValue = (field: string) => mappingOf(field)?.constant_value ?? "";

  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      specs.map((spec) => [spec.omop_field, savedValue(spec.omop_field)]),
    ),
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const changed = specs
      .map((spec) => spec.omop_field)
      .filter(
        (field) =>
          !mappingOf(field)?.source_field &&
          values[field].trim() !== savedValue(field),
      );
    if (!changed.length) {
      toast.success("Fixed values saved");
      return;
    }
    setSaving(true);
    const result = await updateFixedValues(
      scanReportId,
      tableId,
      changed.map((field) => ({
        omop_field: field,
        constant_value: values[field].trim() || null,
      })),
    );
    setSaving(false);
    if (result.errorMessage) {
      toast.error(`Saving the fixed values failed. ${result.errorMessage}`);
    } else {
      toast.success("Fixed values saved");
    }
  };

  if (!isNoteRole(role)) {
    return null;
  }

  return (
    <Card className="max-w-4xl">
      <CardHeader>
        <CardTitle className="text-xl">Fixed values</CardTitle>
        <CardDescription>
          For fields that are the same for every row, such as the language. Leave
          the rest empty.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {specs.map((spec) => {
          const field = spec.omop_field;
          const { label, help } = NOTE_FIELDS[role][field] ?? {
            label: field,
            help: "",
          };
          const mapping = mappingOf(field);
          const id = `fixed-${field}`;
          return (
            <div
              key={field}
              className="grid gap-2 border-b border-border pb-4 md:grid-cols-[18rem_1fr] md:items-start"
            >
              <div>
                <Label htmlFor={id}>{label}</Label>
                <code className="block text-xs text-muted-foreground">
                  {field}
                </code>
                <p className="text-sm text-muted-foreground">{help}</p>
              </div>
              {mapping?.source_field ? (
                <p className="text-sm text-muted-foreground md:py-2">
                  Comes from the column{" "}
                  <span className="font-medium text-foreground">
                    {mapping.source_field_name}
                  </span>
                </p>
              ) : spec.concept ? (
                <ConceptIdInput
                  id={id}
                  value={values[field]}
                  initialName={mapping?.concept_name}
                  onChange={(value) =>
                    setValues((current) => ({ ...current, [field]: value }))
                  }
                  disabled={!canUpdate}
                />
              ) : (
                <Input
                  id={id}
                  className="max-w-sm"
                  value={values[field]}
                  maxLength={255}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      [field]: event.target.value,
                    }))
                  }
                  disabled={!canUpdate}
                />
              )}
            </div>
          );
        })}
        <div>
          <Button onClick={save} disabled={!canUpdate || saving}>
            <Save className="h-4 w-4" />
            {saving ? "Saving…" : "Save fixed values"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
