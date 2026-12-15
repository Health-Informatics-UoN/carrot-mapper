"use client";

import { useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { updateFixedValues } from "@/api/scanreports";
import { Tooltips } from "@/components/core/Tooltips";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NOTE_FIELDS, USUAL_FIXED_VALUES } from "@/constants/note-fields";
import { ConceptIdInput } from "./ConceptIdInput";

// The fields of a note / note_nlp table that are the same for every row, such
// as the language. The rest come from its columns.
export function FixedValues({
  scanReportId,
  tableId,
  role,
  fieldMappings,
  canEdit,
}: {
  scanReportId: string;
  tableId: string;
  role: "note" | "note_nlp";
  fieldMappings: TableFieldMappings;
  canEdit: boolean;
}) {
  const { fields, mappings } = fieldMappings;
  const [open, setOpen] = useState(false);
  const [field, setField] = useState("");
  const [value, setValue] = useState("");
  const [saving, startSaving] = useTransition();

  const label = (name: string) => NOTE_FIELDS[role][name]?.label ?? name;
  const fixed = mappings.filter((mapping) => mapping.constant_value !== null);
  const available = fields.filter(
    (spec) =>
      spec.constant && !mappings.some((m) => m.omop_field === spec.omop_field),
  );
  const spec = fields.find((f) => f.omop_field === field);

  const save = (omop_field: string, constant_value: string | null) =>
    startSaving(async () => {
      const result = await updateFixedValues(scanReportId, tableId, [
        { omop_field, constant_value },
      ]);
      if (result.errorMessage) {
        toast.error(
          `${label(omop_field)} wasn't saved. ${result.errorMessage}`,
        );
        return;
      }
      toast.success(
        constant_value === null
          ? `${label(omop_field)} cleared`
          : `${label(omop_field)} saved`,
      );
      setOpen(false);
      setField("");
      setValue("");
    });

  if (!fixed.length && (!canEdit || !available.length)) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <div className="flex items-center text-muted-foreground">
        Same for every row
        <Tooltips content="For details that don't vary, such as the language, so they don't need a column." />
      </div>
      {fixed.map((mapping) => (
        <Badge key={mapping.omop_field} variant="secondary" className="gap-1">
          {label(mapping.omop_field)}:{" "}
          {mapping.concept_name ?? mapping.constant_value}
          {canEdit && (
            <button
              type="button"
              aria-label={`Clear ${label(mapping.omop_field)}`}
              className="rounded-sm hover:text-destructive disabled:pointer-events-none"
              onClick={() => save(mapping.omop_field, null)}
              disabled={saving}
            >
              <X className="size-3" />
            </button>
          )}
        </Badge>
      ))}
      {canEdit && available.length > 0 && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">
              <Plus className="size-4" />
              Add fixed value
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80">
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (field && value.trim()) {
                  save(field, value.trim());
                }
              }}
            >
              <Select
                value={field}
                onValueChange={(name) => {
                  setField(name);
                  setValue(USUAL_FIXED_VALUES[name] ?? "");
                }}
              >
                <SelectTrigger aria-label="Field to give a fixed value">
                  <SelectValue placeholder="Choose a field" />
                </SelectTrigger>
                <SelectContent>
                  {available.map((option) => (
                    <SelectItem
                      key={option.omop_field}
                      value={option.omop_field}
                    >
                      {label(option.omop_field)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {spec && (
                <>
                  <p className="text-xs text-muted-foreground">
                    {NOTE_FIELDS[role][field]?.help}
                  </p>
                  {spec.concept ? (
                    <ConceptIdInput
                      key={field}
                      ariaLabel={`${label(field)} concept ID`}
                      value={value}
                      onChange={setValue}
                    />
                  ) : (
                    <Input
                      key={field}
                      type={spec.date ? "date" : "text"}
                      aria-label={label(field)}
                      value={value}
                      maxLength={spec.date ? undefined : 250}
                      onChange={(event) => setValue(event.target.value)}
                    />
                  )}
                </>
              )}
              <Button
                type="submit"
                disabled={saving || !field || !value.trim()}
              >
                {saving ? "Saving…" : "Save"}
              </Button>
            </form>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
