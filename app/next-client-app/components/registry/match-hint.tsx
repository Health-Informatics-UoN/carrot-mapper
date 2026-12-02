import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SearchMatch } from "@/types/mapping-registry";
import { Sparkles, Equal } from "lucide-react";

type MatchHintProps = {
  match: SearchMatch;
  label: string;
  example?: string;
};

export function MatchHint({ match, label, example }: MatchHintProps) {
  const fuzzy = match === "fuzzy";
  const Icon = fuzzy ? Sparkles : Equal;

  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`${label} uses ${fuzzy ? "fuzzy search" : "exact match"}`}
            className="inline-flex h-6 items-center gap-1 rounded-full border bg-muted/50 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon className="size-3" />
            {fuzzy ? "Fuzzy" : "Exact"}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end" className="max-w-64">
          <p className="font-medium">
            {fuzzy ? "Fuzzy search" : "Exact match"}
          </p>
          <p className="text-xs text-muted-foreground">
            {fuzzy
              ? "Finding close or exact matches."
              : `Type the full value exactly${example ? `, e.g. ${example}` : ""}. Partial text won't match.`}
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
