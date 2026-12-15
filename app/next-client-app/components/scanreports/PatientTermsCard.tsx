"use client";

import { useEffect, useState, useTransition } from "react";
import { Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import {
  getScanReportValuesV3,
  updateTableNlpSettings,
} from "@/api/scanreports";
import { Tooltips } from "@/components/core/Tooltips";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// The scanned values offered as buttons; any others can be typed
const MAX_SUGGESTIONS = 30;

interface Exclusion {
  source_field: number;
  source_field_name: string;
  excluded_values: string[];
}

// On a note_nlp table's page: which of its terms are the patient's. Negated ones
// and those about relatives would otherwise become the patient's conditions, so
// the table isn't exported until this is answered.
export function PatientTermsCard({
  scanReportId,
  tableId,
  columns,
  settings,
  canEdit,
}: {
  scanReportId: string;
  tableId: string;
  columns: NoteTableColumn[];
  settings: NlpSettings;
  canEdit: boolean;
}) {
  const answered = settings.all_terms_apply || settings.exclusions.length > 0;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Exclusion[]>(settings.exclusions);
  const [saving, startSaving] = useTransition();

  const save = (input: NlpSettingsInput) =>
    startSaving(async () => {
      const result = await updateTableNlpSettings(scanReportId, tableId, input);
      if (result.errorMessage || !result.data) {
        toast.error(
          `Domain record exclusions weren't saved. ${result.errorMessage}`,
        );
        return;
      }
      setDraft(result.data.exclusions);
      setEditing(false);
      toast.success(
        input.all_terms_apply
          ? "No exclusions — all terms will generate domain records"
          : "Domain record exclusions saved",
      );
    });

  if (answered && !editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
        <span className="font-medium">
          {settings.all_terms_apply
            ? "No exclusions — all terms generate domain records"
            : "Excluded from domain records when:"}
        </span>
        {settings.exclusions.map((exclusion) => (
          <span key={exclusion.source_field}>
            {exclusion.source_field_name} is{" "}
            {exclusion.excluded_values.map((value) => (
              <Badge key={value} variant="secondary" className="mr-1 font-mono">
                {value}
              </Badge>
            ))}
          </span>
        ))}
        {canEdit && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => {
              setDraft(settings.exclusions);
              setEditing(true);
            }}
          >
            <Pencil className="size-4" />
            Change
          </Button>
        )}
      </div>
    );
  }

  const unused = columns.filter(
    (column) => !draft.some((row) => row.source_field === column.id),
  );
  const ready =
    draft.length > 0 && draft.every((row) => row.excluded_values.length > 0);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center">
          <CardTitle className="text-xl">
            Exclude terms from domain records <RequiredIndicator />
          </CardTitle>
          <Tooltips
            content="Select columns and values that indicate an NLP mention should not generate an OMOP domain record (e.g. condition, procedure, or measurement) — such as negation, non-patient experiencer (e.g. family history), or uncertain/hypothetical status. Excluded rows are still kept in note_nlp."
            side="right"
          />
        </div>
        <p className="text-sm text-muted-foreground">
          Choose columns and values (e.g. negation or family history) that
          should not create patient domain records.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {draft.map((row) => (
          <ExcludedValues
            key={row.source_field}
            scanReportId={scanReportId}
            tableId={tableId}
            row={row}
            disabled={!canEdit || saving}
            onChange={(excluded_values) =>
              setDraft((rows) =>
                rows.map((r) =>
                  r.source_field === row.source_field
                    ? { ...r, excluded_values }
                    : r,
                ),
              )
            }
            onRemove={() =>
              setDraft((rows) =>
                rows.filter((r) => r.source_field !== row.source_field),
              )
            }
          />
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value=""
            onValueChange={(id) => {
              const column = columns.find((c) => c.id === Number(id));
              if (column) {
                setDraft((rows) => [
                  ...rows,
                  {
                    source_field: column.id,
                    source_field_name: column.name,
                    excluded_values: [],
                  },
                ]);
              }
            }}
            disabled={!canEdit || saving || unused.length === 0}
          >
            <SelectTrigger
              className="w-64"
              aria-label="Add a column that indicates which terms to exclude from domain records"
            >
              <SelectValue
                placeholder={
                  draft.length ? "Add another column" : "Choose a column"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {unused.map((column) => (
                <SelectItem key={column.id} value={column.id.toString()}>
                  {column.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {draft.length > 0 ? (
            <Button
              onClick={() =>
                save({
                  exclusions: draft.map(
                    ({ source_field, excluded_values }) => ({
                      source_field,
                      excluded_values,
                    }),
                  ),
                })
              }
              disabled={!canEdit || saving || !ready}
            >
              {saving ? "Saving…" : "Save"}
            </Button>
          ) : (
            <>
              <span className="text-sm text-muted-foreground">or</span>
              <Button
                variant="outline"
                onClick={() => save({ all_terms_apply: true })}
                disabled={!canEdit || saving}
              >
                No exclusions needed
              </Button>
            </>
          )}
          {editing && (
            <Button
              variant="ghost"
              onClick={() => setEditing(false)}
              disabled={saving}
            >
              Cancel
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// One column's values to leave out: its scanned values to pick from, and a box
// for any the scan report doesn't have
function ExcludedValues({
  scanReportId,
  tableId,
  row,
  disabled,
  onChange,
  onRemove,
}: {
  scanReportId: string;
  tableId: string;
  row: Exclusion;
  disabled: boolean;
  onChange: (values: string[]) => void;
  onRemove: () => void;
}) {
  const [scanned, setScanned] = useState<string[] | null>(null);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    let current = true;
    getScanReportValuesV3(
      scanReportId,
      tableId,
      row.source_field.toString(),
      `page_size=${MAX_SUGGESTIONS}`,
    ).then((page) => {
      if (current) {
        setScanned(page.results.map((v) => v.value).filter((v) => v.trim()));
      }
    });
    return () => {
      current = false;
    };
  }, [scanReportId, tableId, row.source_field]);

  const chosen = row.excluded_values;
  const toggle = (value: string) =>
    onChange(
      chosen.includes(value)
        ? chosen.filter((v) => v !== value)
        : [...chosen, value],
    );
  const add = () => {
    const value = typed.trim();
    if (value && !chosen.includes(value)) {
      onChange([...chosen, value]);
    }
    setTyped("");
  };
  const options = [
    ...(scanned ?? []),
    ...chosen.filter((v) => !scanned?.includes(v)),
  ];

  return (
    <div
      role="group"
      aria-label={`Exclude terms from domain records by ${row.source_field_name}`}
      className="flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex items-center gap-2 text-sm">
        <span>
          Exclude from domain records when{" "}
          <span className="font-semibold">{row.source_field_name}</span> is
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          aria-label={`Remove ${row.source_field_name}`}
          onClick={onRemove}
          disabled={disabled}
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {scanned === null && (
          <span className="text-sm text-muted-foreground">
            Loading its values…
          </span>
        )}
        {options.map((value) => (
          <Button
            key={value}
            size="sm"
            variant={chosen.includes(value) ? "default" : "outline"}
            aria-pressed={chosen.includes(value)}
            className="max-w-64 font-mono"
            onClick={() => toggle(value)}
            disabled={disabled}
          >
            <span className="truncate">{value}</span>
          </Button>
        ))}
        <Input
          className="h-9 w-48"
          aria-label={`Another value of ${row.source_field_name}`}
          placeholder="Another value"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
          onBlur={add}
          disabled={disabled}
        />
        {typed.trim() && (
          <Button size="sm" variant="outline" onClick={add} disabled={disabled}>
            <Plus className="size-4" />
            Add
          </Button>
        )}
      </div>
    </div>
  );
}
