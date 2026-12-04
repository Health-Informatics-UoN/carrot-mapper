"use client";

import { useId } from "react";
import * as RadioGroup from "@radix-ui/react-radio-group";
import type { PublishStatus } from "@/api/registry";
import { Tooltips } from "@/components/core/Tooltips";
import { cn } from "@/lib/utils";

/* ---- Interfaces & Constants ---- */

// What happens to the new version once its import has finished.
const STATUSES: {
  value: PublishStatus;
  label: string;
  description: string;
}[] = [
  {
    value: "PUBLISHED",
    label: "Publish now",
    description: "Listed and searchable by everyone",
  },
  {
    value: "DRAFT",
    label: "Save as draft",
    description: "Hidden from the public registry until you publish it",
  },
];

// Props for the selected status.
interface Props {
  status: PublishStatus;
  onChange: (status: PublishStatus) => void;
}

/**
 * Chooses whether a new mapping set version is published as soon as its
 * import finishes, or kept as a draft to review and publish later from the
 * version's page in the Registry.
 */
export function RegistryStatusField({ status, onChange }: Props) {
  const id = useId();
  const labelId = `${id}-label`;

  return (
    <div className="min-w-0 space-y-2">
      {/* Field label and information tooltip. */}
      <div className="flex items-center gap-1">
        <span id={labelId} className="text-sm font-medium">
          Status once imported
        </span>

        <Tooltips
          content="A draft can be reviewed and published later from its page in the Registry."
          side="top"
        />
      </div>

      <RadioGroup.Root
        value={status}
        onValueChange={(value) => {
          const option = STATUSES.find((option) => option.value === value);
          if (option) onChange(option.value);
        }}
        loop
        aria-labelledby={labelId}
        className="grid gap-2 sm:grid-cols-2"
      >
        {STATUSES.map((option) => {
          const optionId = `${id}-${option.value}`;
          const optionLabelId = `${optionId}-label`;
          const optionDescriptionId = `${optionId}-description`;

          return (
            <RadioGroup.Item
              key={option.value}
              id={optionId}
              value={option.value}
              aria-labelledby={optionLabelId}
              aria-describedby={optionDescriptionId}
              className={cn(
                // Base card styling, matching the release type selector.
                "flex min-w-0 cursor-pointer flex-col items-start",
                "rounded-md border px-3 py-2",
                "text-left transition-colors",

                // Keyboard focus styling.
                "focus-visible:outline-none",
                "focus-visible:ring-2 focus-visible:ring-ring",
                "focus-visible:ring-offset-2",

                // Selected state.
                "data-[state=checked]:border-primary",
                "data-[state=checked]:bg-primary/5",

                // Unselected state.
                "data-[state=unchecked]:border-input",
                "data-[state=unchecked]:hover:bg-accent",
              )}
            >
              <span className="flex items-center gap-2">
                {/* Visual selection indicator. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center",
                    "justify-center rounded-full border border-primary",
                  )}
                >
                  <RadioGroup.Indicator className="h-2 w-2 rounded-full bg-primary" />
                </span>

                <span id={optionLabelId} className="text-sm font-medium">
                  {option.label}
                </span>
              </span>

              <span
                id={optionDescriptionId}
                className="mt-1 text-xs text-muted-foreground"
              >
                {option.description}
              </span>
            </RadioGroup.Item>
          );
        })}
      </RadioGroup.Root>
    </div>
  );
}
