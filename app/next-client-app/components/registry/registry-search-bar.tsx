import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTypewriterPlaceholder } from "@/lib/hooks/useTypewriterPlaceholder";
import type { SearchField, SearchFieldOption } from "@/types/mapping-registry";
import { MatchHint } from "./match-hint";

type RegistrySearchBarProps = {
  fieldOptions: SearchFieldOption[];
  field: SearchField;
  query: string;
  isLoading: boolean;
  onFieldChange: (field: SearchField) => void;
  onQueryChange: (query: string) => void;
  mode?: "live" | "submit";
};

export function RegistrySearchBar({
  fieldOptions,
  field,
  query,
  onFieldChange,
  onQueryChange,
  mode = "live",
}: RegistrySearchBarProps) {
  const selected = fieldOptions.find((option) => option.value === field);
  const example = useTypewriterPlaceholder(selected?.examples ?? []);

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 rounded-xl border bg-background p-2 shadow-sm sm:flex-row">
        <Select
          value={field}
          onValueChange={(value) => onFieldChange(value as SearchField)}
        >
          <SelectTrigger
            aria-label="Search by"
            className="h-9 w-full shrink-0 w-42"
          >
            <SelectValue placeholder="Search by" />
          </SelectTrigger>
          <SelectContent>
            {fieldOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <label className="sr-only" htmlFor="registry-search">
          Search published Registry content
        </label>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="registry-search"
            type="text"
            autoComplete="off"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={`Try ${example}${query ? "" : "|"}`}
            className="pl-9 pr-28"
          />
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {query && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Clear search text"
                onClick={() => onQueryChange("")}
                className="size-6"
              >
                <X className="size-4" />
              </Button>
            )}
            {selected && (
              <MatchHint
                match={selected.match}
                label={selected.label}
                example={selected.examples[0]}
              />
            )}
          </div>
        </div>
        {mode === "submit" ? (
          <Button type="submit" className="h-9 shrink-0 px-4">
            Search
          </Button>
        ) : (
          <div className="flex items-center justify-center px-2 text-xs text-muted-foreground sm:whitespace-nowrap">
            <span>Live search</span>
          </div>
        )}
      </div>
    </div>
  );
}
