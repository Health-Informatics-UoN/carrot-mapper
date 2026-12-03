"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { AlertCircle, ExternalLink, FileText, InfoIcon } from "lucide-react";
import { Portal as TooltipPortal } from "@radix-ui/react-tooltip";
import { getRegistryLicenses, type RegistryLicense } from "@/api/licenses";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LICENSE_SUMMARIES } from "@/constants/mapping-registry";

/* ---- Interfaces & Constants ---- */

// Picker order: the allowlist's order in LICENSE_SUMMARIES, then any others.
const LICENSE_ORDER = Object.keys(LICENSE_SUMMARIES);
const orderOf = (id: string) => {
  const index = LICENSE_ORDER.indexOf(id);
  return index === -1 ? LICENSE_ORDER.length : index;
};

// Props for the selected licence, validation feedback and selection callback.
interface Props {
  license: string;
  validationError?: string;
  onChange: (license: string) => void;
}

/**
 * Licence select for publishing mapping sets to the Registry.
 *
 * The Registry accepts only a short allowlist of open licences. Each option
 * has a plain-English summary; the chosen one links to the licence text.
 */
export function RegistryLicenseField({
  license,
  validationError,
  onChange,
}: Props) {
  const id = useId();
  const labelId = `${id}-label`;
  const errorId = `${id}-error`;
  const triggerId = `${id}-trigger`;
  const summaryId = `${id}-summary`;

  // Store the available licences and their API loading/error states.
  const [licenses, setLicenses] = useState<RegistryLicense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Fetch licences from the backend when the component mounts.
  // Ignore responses after unmounting to avoid stale state updates.
  useEffect(() => {
    let active = true;
    getRegistryLicenses()
      .then((result) => {
        if (!active) return;
        if (result.ok) setLicenses(result.licenses);
        else setError(result.message);
      })
      .catch(() => {
        if (active) setError("Could not load licences from the Carrot API.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const options = useMemo(
    () =>
      licenses
        .filter((item) => !item.is_deprecated)
        .sort((a, b) => orderOf(a.id) - orderOf(b.id)),
    [licenses],
  );
  const selected = options.find((item) => item.id === license);

  return (
    <div className="min-w-0 space-y-2">
      {/* Licence label, required indicator and information tooltip. */}
      <div className="flex items-center gap-1">
        <span id={labelId} className="text-sm font-medium">
          License{" "}
          <span aria-hidden="true">
            <RequiredIndicator />
          </span>
        </span>
        <TooltipProvider delayDuration={100}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="License information"
                className="ml-1 text-muted-foreground"
              >
                <InfoIcon className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent
                collisionPadding={8}
                className="max-w-[min(24rem,calc(100vw-2rem))] text-center whitespace-pre-wrap"
              >
                The Registry accepts open licences only. Others may reuse your
                mappings under the licence you choose, and it can&apos;t be
                changed once published.
              </TooltipContent>
            </TooltipPortal>
          </Tooltip>
        </TooltipProvider>
      </div>

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading licences...
        </p>
      ) : error ? (
        <p className="flex items-center gap-1 text-xs text-destructive">
          <AlertCircle className="size-3" />
          {error}
        </p>
      ) : (
        <>
          <Select value={license} onValueChange={onChange} required>
            <SelectTrigger
              id={triggerId}
              aria-labelledby={labelId}
              aria-invalid={!!validationError}
              aria-describedby={
                [selected && summaryId, validationError && errorId]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            >
              {/* Only the name in the closed select; the list shows more. */}
              <SelectValue placeholder="Select a licence...">
                {selected && (
                  <span className="flex min-w-0 items-center gap-2">
                    <FileText
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate">{selected.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {selected.id}
                    </span>
                  </span>
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {options.map((item) => (
                <SelectItem key={item.id} value={item.id} className="py-2">
                  <span className="flex flex-col">
                    <span className="flex items-baseline gap-2">
                      <span className="font-medium">{item.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {item.id}
                      </span>
                    </span>
                    {LICENSE_SUMMARIES[item.id] && (
                      <span className="text-xs text-muted-foreground">
                        {LICENSE_SUMMARIES[item.id]}
                      </span>
                    )}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* The chosen licence's summary and full text. */}
          {selected && (
            <p
              id={summaryId}
              className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground"
            >
              {LICENSE_SUMMARIES[selected.id] && (
                <span className="text-foreground">
                  {LICENSE_SUMMARIES[selected.id]}.
                </span>
              )}
              <a
                href={selected.license_iri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline"
              >
                Read licence
                <ExternalLink aria-hidden="true" className="size-3" />
                <span className="sr-only">
                  {" "}
                  {selected.label} (opens in a new tab)
                </span>
              </a>
            </p>
          )}
        </>
      )}

      {/* Parent form validation errors. */}
      {validationError && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {validationError}
        </p>
      )}
    </div>
  );
}
