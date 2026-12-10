"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import { REGISTRY_TERMS_PATH } from "@/constants/mapping-registry";

/* ---- Interfaces ---- */

interface Props {
  accepted: boolean;
  onChange: (accepted: boolean) => void;
  validationError?: string;
  /** Where the licence comes from: picked in the form, or the uploaded file. */
  licenceSource?: "selected" | "file";
}

/**
 * The publisher's acceptance of the Registry Terms, which every way of
 * publishing to the Registry requires.
 */
export function RegistryTermsField({
  accepted,
  onChange,
  validationError,
  licenceSource = "selected",
}: Props) {
  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <Checkbox
          id="registry-accept-terms"
          name="acceptTerms"
          checked={accepted}
          onCheckedChange={(checked) => onChange(checked === true)}
          aria-required="true"
          aria-invalid={!!validationError}
          aria-describedby={
            validationError ? "registry-accept-terms-error" : undefined
          }
          className="mt-0.5"
        />
        <Label
          htmlFor="registry-accept-terms"
          className="block text-sm leading-snug font-normal"
        >
          I confirm that I have the right to share these mappings under{" "}
          {licenceSource === "file"
            ? "the licence given in the file"
            : "the selected licence"}
          , including any content from licensed vocabularies. I understand the
          implications of publishing and agree to the{" "}
          {/* New tab, so the form isn't lost. */}
          <a
            href={REGISTRY_TERMS_PATH}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium underline"
          >
            Registry Terms ↗
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          . <RequiredIndicator />
        </Label>
      </div>
      {validationError && (
        <p
          id="registry-accept-terms-error"
          role="alert"
          className="text-xs text-destructive"
        >
          {validationError}
        </p>
      )}
    </div>
  );
}
