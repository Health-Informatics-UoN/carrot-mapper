"use client";

import { TriangleAlert } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Tooltips } from "@/components/core/Tooltips";

/* ---- Interfaces ---- */

// Props for controlling whether author ORCID identifiers are included.
interface Props {
  includeAuthorOrcidIds: boolean;
  onIncludeChange: (include: boolean) => void;
}

/**
 * Checkbox field for including author and co-author ORCID identifiers
 * in the published SSSOM metadata.
 *
 * Displays guidance when enabled to remind users that ORCID identifiers
 * must be available in their profiles before publication.
 */
export function RegistryOrcidFields({
  includeAuthorOrcidIds,
  onIncludeChange,
}: Props) {
  return (
    <div className="space-y-3">
      {/* Checkbox for enabling or disabling ORCID inclusion. */}
      <div className="flex items-center gap-2">
        <Checkbox
          id="include-orcids"
          name="include_author_orcid_ids"
          checked={includeAuthorOrcidIds}
          onCheckedChange={(checked) => onIncludeChange(checked === true)}
        />
        <Label htmlFor="include-orcids">Include ORCID(s)</Label>

        {/* Tooltip explaining where ORCID identifiers are retrieved from. */}
        <Tooltips
          content="Include author and co-author ORCID identifiers from their profiles in the SSSOM metadata."
          side="right"
        />
      </div>

      {/* Show a reminder to update profile ORCIDs only when inclusion is enabled. */}
      {includeAuthorOrcidIds && (
        <div className="ml-3 flex items-center gap-3 border-l-2 border-border bg-muted/30 px-3 py-2 text-sm text-foreground">
          <TriangleAlert
            aria-hidden="true"
            className="size-5 shrink-0 text-muted-foreground"
          />
          <p>
            Please make sure your ORCID and co-authors&apos; ORCIDs are added in
            the My profile page. Missing ORCIDs won&apos;t show in the published
            SSSOM.
          </p>
        </div>
      )}
    </div>
  );
}
