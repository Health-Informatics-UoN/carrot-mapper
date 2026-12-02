"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronsUpDown, FileText } from "lucide-react";
import { getRegistryLicenses, type RegistryLicense } from "@/api/licenses";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltips } from "@/components/core/Tooltips";

/* ---- Interfaces & Constants ---- */

// SPDX identifiers displayed first as recommended licences for SSSOM.
const RECOMMENDED_LICENSE_IDS = ["CC0-1.0", "CC-BY-4.0", "ODbL-1.0"];

// Props for the selected licence, validation feedback and selection callback.
interface Props {
  license: string;
  validationError?: string;
  onChange: (license: string) => void;
}

/**
 * Searchable licence selector for publishing mapping sets to the Registry.
 *
 * Retrieves licences from the Carrot backend, prioritises recommended
 * SSSOM licences and supports searching and filtering by open licence status.
 */
export function RegistryLicenseField({
  license,
  validationError,
  onChange,
}: Props) {
  // Store the available licences and their API loading/error states.
  const [licenses, setLicenses] = useState<RegistryLicense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Manage dropdown visibility, search input and open licence filtering.
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);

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

  // Resolve the selected SPDX ID to its corresponding licence details.
  const selectedLicense = licenses.find((item) => item.id === license);

  // Filter out deprecated licences and apply the search and is_open filters.
  const filteredLicenses = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return licenses.filter(
      (item) =>
        !item.is_deprecated &&
        (!openOnly || item.is_open) &&
        (item.id.toLowerCase().includes(needle) ||
          item.label.toLowerCase().includes(needle)),
    );
  }, [licenses, search, openOnly]);

  // Separate recommended SSSOM licences from all other matching licences.
  const recommended = RECOMMENDED_LICENSE_IDS.flatMap((id) =>
    filteredLicenses.filter((item) => item.id === id),
  );
  const otherLicenses = filteredLicenses.filter(
    (item) => !RECOMMENDED_LICENSE_IDS.includes(item.id),
  );

  // Limit the initially displayed results to keep the dropdown manageable.
  const visibleOtherLicenses = otherLicenses.slice(0, 100);

  return (
    <div className="min-w-0 space-y-2">
      {/* Licence label, required indicator and information tooltip. */}
      <div className="flex items-center gap-1">
        <Label htmlFor="registry-license">
          License <RequiredIndicator />
        </Label>
        <Tooltips
          content="Please choose a license for this SSSOM mapping set from the active SPDX licenses below."
          side="right"
        />
      </div>

      {/* Searchable dropdown for selecting a licence from the backend list. */}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id="registry-license"
            type="button"
            role="combobox"
            variant="outline"
            aria-expanded={open}
            aria-required="true"
            aria-invalid={!!validationError}
            aria-describedby={
              validationError ? "registry-license-error" : undefined
            }
            className="w-full justify-between gap-2 font-normal"
          >
            <span className="flex min-w-0 items-center gap-2">
              <FileText
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="truncate">
                {selectedLicense
                  ? `${selectedLicense.id} — ${selectedLicense.label}`
                  : "Select a licence..."}
              </span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[min(24rem,calc(100vw-2rem))] overflow-hidden p-0 shadow-lg"
          align="end"
        >
          <Command shouldFilter={false}>
            {/* Search licences by their SPDX identifier or display name. */}
            <CommandInput
              placeholder="Search name or SPDX ID..."
              value={search}
              onValueChange={setSearch}
            />

            {/* Optional filter for licences marked as open by the backend. */}
            <div className="flex items-center gap-2 border-b bg-muted/30 px-3 py-2.5">
              <Checkbox
                id="registry-open-only"
                checked={openOnly}
                onCheckedChange={(checked) => setOpenOnly(checked === true)}
              />
              <Label htmlFor="registry-open-only">Open licences only</Label>
            </div>

            {/* Display loading, API errors or the filtered licence groups. */}
            <CommandList className="max-h-72">
              {loading ? (
                <p className="p-4 text-sm text-muted-foreground">
                  Loading licences...
                </p>
              ) : error ? (
                <p className="p-4 text-sm text-destructive">{error}</p>
              ) : (
                <>
                  <CommandEmpty>No matching licences found.</CommandEmpty>

                  {/* Prioritise CC0, CC-BY and ODbL when available. */}
                  {recommended.length > 0 && (
                    <CommandGroup heading="Recommended for SSSOM">
                      {recommended.map((item) => (
                        <CommandItem
                          key={item.id}
                          value={item.id}
                          onSelect={() => {
                            onChange(item.id);
                            setOpen(false);
                          }}
                          className="gap-3 px-3 py-2"
                        >
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="font-medium">{item.id}</span>
                            <span className="whitespace-normal text-xs text-muted-foreground">
                              {item.label}
                            </span>
                          </span>
                          <Check
                            aria-hidden="true"
                            className={`size-4 shrink-0 ${license === item.id ? "opacity-100" : "opacity-0"}`}
                          />
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  )}

                  {/* Visually separate recommended licences from other licences. */}
                  {recommended.length > 0 && otherLicenses.length > 0 && (
                    <CommandSeparator className="mx-0 my-1" />
                  )}

                  {/* Display other matching licences with a maximum of 100 results. */}
                  {otherLicenses.length > 0 && (
                    <CommandGroup heading="Other licences">
                      {visibleOtherLicenses.map((item) => (
                        <CommandItem
                          key={item.id}
                          value={item.id}
                          onSelect={() => {
                            onChange(item.id);
                            setOpen(false);
                          }}
                          className="gap-3 px-3 py-2"
                        >
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="font-medium">{item.id}</span>
                            <span className="whitespace-normal text-xs text-muted-foreground">
                              {item.label}
                            </span>
                          </span>
                          <Check
                            aria-hidden="true"
                            className={`size-4 shrink-0 ${license === item.id ? "opacity-100" : "opacity-0"}`}
                          />
                        </CommandItem>
                      ))}

                      {/* Prompt users to refine their search when results exceed the display limit. */}
                      {otherLicenses.length > visibleOtherLicenses.length && (
                        <p className="px-2 py-2 text-xs text-muted-foreground">
                          Refine your search to see more results.
                        </p>
                      )}
                    </CommandGroup>
                  )}
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {/* Display licence API errors and parent form validation errors. */}
      {error && (
        <p className="flex items-center gap-1 text-xs text-destructive">
          <AlertCircle className="size-3" />
          {error}
        </p>
      )}
      {validationError && (
        <p id="registry-license-error" className="text-xs text-destructive">
          {validationError}
        </p>
      )}
    </div>
  );
}
