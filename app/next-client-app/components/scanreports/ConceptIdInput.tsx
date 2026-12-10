"use client";

import { useEffect, useRef, useState } from "react";
import { lookupConcept } from "@/api/concepts";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// A concept id input that shows the concept's name once an id is entered,
// so people can check they typed the concept they meant. Give it a label
// (`id` for a <Label htmlFor>, or `ariaLabel`) naming the field it fills.
// `filter` limits the lookup to a domain and / or vocabulary.
export function ConceptIdInput({
  id,
  ariaLabel,
  value,
  onChange,
  initialName,
  filter,
  disabled,
  placeholder = "Concept ID",
}: {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  initialName?: string | null;
  filter?: ConceptFilter;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [name, setName] = useState<string | null>(initialName ?? null);
  // An id that comes without a name is looked up on mount: it may be one that
  // was saved but isn't (or is no longer) valid for this field
  const [status, setStatus] = useState<"idle" | "loading" | "unknown">(
    value && !initialName ? "loading" : "idle",
  );
  // Each lookup's number: a reply is only shown if no edit or newer lookup
  // came after it, so a slow reply can't name a different id than the one shown
  const latest = useRef(0);

  const check = async (text: string) => {
    const request = ++latest.current;
    if (!/^\d+$/.test(text)) {
      setName(null);
      setStatus(text ? "unknown" : "idle");
      return;
    }
    setStatus("loading");
    const concept = await lookupConcept(Number(text), filter);
    if (request !== latest.current) {
      return;
    }
    setName(concept?.concept_name ?? null);
    setStatus(concept ? "idle" : "unknown");
  };

  useEffect(() => {
    if (value && !initialName) {
      check(value);
    }
    // Only for the id the input starts with; later ones are checked on blur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unknown = status === "unknown";

  return (
    <div className="flex flex-col gap-1">
      <Input
        id={id}
        aria-label={ariaLabel}
        aria-invalid={unknown}
        inputMode="numeric"
        className="max-w-48"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => {
          latest.current++;
          setName(null);
          setStatus("idle");
          onChange(event.target.value.trim());
        }}
        onBlur={(event) => check(event.target.value.trim())}
        onKeyDown={(event) => {
          // Enter submits the form without leaving the input
          if (event.key === "Enter") {
            check(event.currentTarget.value.trim());
          }
        }}
      />
      <span
        role="status"
        className={cn(
          "text-sm min-h-5",
          unknown
            ? "text-destructive"
            : status === "idle" && name
              ? "text-green-700 dark:text-green-500"
              : "text-muted-foreground",
        )}
      >
        {status === "loading" && "Looking up concept…"}
        {unknown &&
          (filter
            ? "No matching Type concept with this ID"
            : "No concept with this ID")}
        {status === "idle" && name && `Chosen Type Concept: ${name}`}
      </span>
    </div>
  );
}
