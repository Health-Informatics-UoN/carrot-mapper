"use client";

import { useState, useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { updateColumnUses } from "@/api/scanreports";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NOTE_FIELDS } from "@/constants/note-fields";

// How a column fills an OMOP field: copied as it is, through the concepts its
// values are mapped to, or as a vocabulary's codes that Transform looks up
type How = "copy" | "values" | "vocabulary";
// A choice in the menu: one of those ways for one field, or "records": its
// concepts make records of their own, as on a standard table
type Choice = `${How}:${string}` | "records";

const CONCEPT_CHOICE = /^(values|vocabulary):|^records$/;

function savedChoices(
  column: NoteTableColumn,
  mappings: TableFieldMapping[],
): Choice[] {
  const choices = mappings
    .filter((mapping) => mapping.source_field === column.id)
    .map(
      (mapping): Choice =>
        `${
          mapping.vocabulary_id
            ? "vocabulary"
            : mapping.map_values
              ? "values"
              : "copy"
        }:${mapping.omop_field}`,
    );
  return column.map_to_concepts ? [...choices, "records"] : choices;
}

// What a column of a note / note_nlp table is used for. Opens a menu to tick
// uses, which are saved together when it closes.
export function ColumnUseMenu({
  scanReportId,
  tableId,
  role,
  column,
  fieldMappings,
  vocabularies,
  canEdit,
}: {
  scanReportId: string;
  tableId: string;
  role: "note" | "note_nlp";
  column: NoteTableColumn;
  fieldMappings: TableFieldMappings;
  vocabularies: Vocabulary[];
  canEdit: boolean;
}) {
  const { fields, mappings } = fieldMappings;
  const saved = savedChoices(column, mappings);
  const savedVocabulary =
    mappings.find((m) => m.source_field === column.id && m.vocabulary_id)
      ?.vocabulary_id ?? "";

  const [open, setOpen] = useState(false);
  // What's ticked but not saved; null when it's what's saved
  const [draft, setDraft] = useState<Choice[] | null>(null);
  const [saving, startSaving] = useTransition();

  const choices = draft ?? saved;
  const needsVocabulary = choices.some((c) => c.startsWith("vocabulary:"));

  const label = (choice: Choice) => {
    if (choice === "records") {
      return "Map to concepts";
    }
    const field = choice.slice(choice.indexOf(":") + 1);
    return NOTE_FIELDS[role][field]?.label ?? field;
  };

  const save = (next: Choice[], vocabularyId: string) =>
    startSaving(async () => {
      const result = await updateColumnUses(scanReportId, tableId, column.id, {
        uses: next
          .filter((choice) => choice !== "records")
          .map((choice) => {
            const [how, omop_field] = choice.split(":");
            return {
              omop_field,
              map_values: how === "values",
              vocabulary_id: how === "vocabulary" ? vocabularyId : null,
            };
          }),
        map_to_concepts: next.includes("records"),
      });
      if (result.errorMessage) {
        toast.error(`${column.name} wasn't changed. ${result.errorMessage}`);
      } else {
        toast.success(
          next.length
            ? `${column.name}: ${next.map(label).join(", ")}`
            : `${column.name} isn't used`,
        );
      }
      setDraft(null);
    });

  const onOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen || !draft) {
      return;
    }
    if (
      draft.length === saved.length &&
      draft.every((choice) => saved.includes(choice))
    ) {
      setDraft(null);
    } else if (!needsVocabulary || savedVocabulary) {
      save(draft, savedVocabulary);
    }
    // Otherwise it's saved once the vocabulary is chosen, below
  };

  const toggle = (choice: Choice) => {
    if (choices.includes(choice)) {
      setDraft(choices.filter((c) => c !== choice));
      return;
    }
    // A column's values are only mapped to concepts for one thing
    const next = choices.filter(
      (c) => !(CONCEPT_CHOICE.test(choice) && CONCEPT_CHOICE.test(c)),
    );
    next.push(choice);
    // The type as it is in the source data belongs with its concept, so it's
    // ticked too. It can be unticked.
    if (
      choice === "values:note_class_concept_id" &&
      !next.includes("copy:note_source_value") &&
      !mappings.some((m) => m.omop_field === "note_source_value")
    ) {
      next.push("copy:note_source_value");
    }
    setDraft(next);
  };

  // The other column, or fixed value, that fills a field now: choosing the
  // field here takes it over
  const takenFrom = (spec: TableFieldSpec) => {
    const mapping = mappings.find((m) => m.omop_field === spec.omop_field);
    if (!mapping || spec.multiple || mapping.source_field === column.id) {
      return null;
    }
    return mapping.source_field_name ?? "a fixed value";
  };

  const item = (how: How, spec: TableFieldSpec) => {
    const choice: Choice = `${how}:${spec.omop_field}`;
    const { help } = NOTE_FIELDS[role][spec.omop_field] ?? { help: "" };
    const taken = takenFrom(spec);
    return (
      <DropdownMenuCheckboxItem
        key={choice}
        checked={choices.includes(choice)}
        onCheckedChange={() => toggle(choice)}
        onSelect={(event) => event.preventDefault()}
      >
        <div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">
              {label(choice)}
              {spec.required && (
                <>
                  {" "}
                  <RequiredIndicator />
                  <span className="sr-only">required</span>
                </>
              )}
            </span>
            {taken && (
              <span className="text-xs text-muted-foreground">
                now from {taken}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{help}</p>
        </div>
      </DropdownMenuCheckboxItem>
    );
  };

  const groups: { title: string; items: React.ReactNode[] }[] = [
    {
      title: "Copy the column to",
      items: fields.filter((f) => f.source).map((f) => item("copy", f)),
    },
    {
      title: "Look up its codes in a vocabulary for",
      items: fields
        .filter((f) => f.vocabulary)
        .map((f) => item("vocabulary", f)),
    },
    {
      title: "Map its values to concepts for",
      items: fields.filter((f) => f.values).map((f) => item("values", f)),
    },
  ].filter((group) => group.items.length);

  return (
    <div className="flex flex-col gap-2">
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="h-auto min-h-9 w-full max-w-64 justify-between whitespace-normal text-left"
            disabled={!canEdit || saving}
            aria-label={`What ${column.name} is used for: ${
              choices.map(label).join(", ") || "not used"
            }`}
          >
            <span className={choices.length ? "" : "text-muted-foreground"}>
              {saving ? "Saving…" : choices.map(label).join(", ") || "Not used"}
            </span>
            <ChevronDown className="size-4 shrink-0 opacity-50" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="max-h-(--radix-dropdown-menu-content-available-height) w-80 overflow-y-auto"
        >
          {groups.map((group, index) => (
            <div key={group.title}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{group.title}</DropdownMenuLabel>
              {group.items}
            </div>
          ))}
          {role === "note" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Not part of the note</DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={choices.includes("records")}
                onCheckedChange={() => toggle("records")}
                onSelect={(event) => event.preventDefault()}
              >
                <div>
                  <span className="font-medium">Map to concepts</span>
                  <p className="text-xs text-muted-foreground">
                    Its concepts make records of their own, such as conditions,
                    as on a standard table.
                  </p>
                </div>
              </DropdownMenuCheckboxItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {needsVocabulary && (
        <Select
          value={savedVocabulary || undefined}
          onValueChange={(vocabularyId) => save(choices, vocabularyId)}
          disabled={!canEdit || saving}
        >
          <SelectTrigger
            className="max-w-64"
            aria-label={`Vocabulary of the codes in ${column.name}`}
          >
            <SelectValue placeholder="Choose the codes' vocabulary" />
          </SelectTrigger>
          <SelectContent>
            {vocabularies.map((v) => (
              <SelectItem key={v.vocabulary_id} value={v.vocabulary_id}>
                {v.vocabulary_id}
                {v.vocabulary_name && v.vocabulary_name !== v.vocabulary_id
                  ? ` (${v.vocabulary_name})`
                  : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
