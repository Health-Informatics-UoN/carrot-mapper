"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import { Textarea } from "@/components/ui/textarea";
import { Tooltips } from "@/components/core/Tooltips";
import {
  DEFAULT_LICENSE_IRIS,
  ORCID_REGEX,
} from "@/lib/registry/sssom-wizard-constants";
import {
  isValidHttpUri,
  isValidSetVersion,
  type ConversionOptions,
  type WizardMetadata,
} from "@/lib/registry/sssom-wizard-builder";
import { RegistryLicenseField } from "./RegistryLicenseField";

interface Props {
  metadata: WizardMetadata;
  options: ConversionOptions;
  /** Present when building a new version of an existing mapping set. */
  lockedSetUri?: string;
  latestVersion?: string | null;
  onChangeMetadata: (next: WizardMetadata) => void;
  onChangeOptions: (next: ConversionOptions) => void;
}

export function SssomWizardStepMetadata({
  metadata,
  options,
  lockedSetUri,
  latestVersion,
  onChangeMetadata,
  onChangeOptions,
}: Props) {
  const uriError =
    metadata.mapping_set_id && !isValidHttpUri(metadata.mapping_set_id)
      ? "Must be a valid http:// or https:// URI."
      : "";
  const versionError =
    metadata.mapping_set_version &&
    !isValidSetVersion(metadata.mapping_set_version)
      ? "Use SemVer (e.g. 1.0.0) or an ISO date (YYYY-MM-DD)."
      : "";
  const orcidError =
    metadata.creator_orcid && !ORCID_REGEX.test(metadata.creator_orcid.trim())
      ? "Use the format 0000-0000-0000-0000."
      : "";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="wiz-title">
              Mapping set title <RequiredIndicator />
            </Label>
          </div>
          <Input
            id="wiz-title"
            placeholder="e.g. TRE Primary Care to OMOP Mappings"
            value={metadata.mapping_set_title}
            onChange={(e) =>
              onChangeMetadata({
                ...metadata,
                mapping_set_title: e.target.value,
              })
            }
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="wiz-set-id">
              Mapping set ID (URI) <RequiredIndicator />
            </Label>
            <Tooltips
              content="A stable URI that uniquely identifies this mapping set across versions (e.g. https://your-org.org/mappings/dataset-omop)."
              side="right"
            />
          </div>
          <Input
            id="wiz-set-id"
            placeholder="https://example.org/mapping-sets/my-mappings"
            value={metadata.mapping_set_id}
            disabled={!!lockedSetUri}
            onChange={(e) =>
              onChangeMetadata({
                ...metadata,
                mapping_set_id: e.target.value,
              })
            }
            aria-invalid={!!uriError}
          />
          {lockedSetUri ? (
            <p className="text-xs text-muted-foreground">
              Locked to this mapping set so the file uploads as a new version.
            </p>
          ) : (
            uriError && <p className="text-xs text-destructive">{uriError}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="wiz-version">
              Version <RequiredIndicator />
            </Label>
            <Tooltips
              content="SemVer MAJOR.MINOR.PATCH (e.g. 1.0.0) or an ISO date (YYYY-MM-DD)."
              side="right"
            />
          </div>
          <Input
            id="wiz-version"
            placeholder="1.0.0"
            value={metadata.mapping_set_version}
            onChange={(e) =>
              onChangeMetadata({
                ...metadata,
                mapping_set_version: e.target.value,
              })
            }
            aria-invalid={!!versionError}
          />
          {latestVersion && (
            <p className="text-xs text-muted-foreground">
              Latest published version: <code>{latestVersion}</code> (new
              version must be higher).
            </p>
          )}
          {versionError && (
            <p className="text-xs text-destructive">{versionError}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="wiz-orcid">Creator ORCID iD (optional)</Label>
          <Input
            id="wiz-orcid"
            placeholder="0000-0002-1825-0097"
            value={metadata.creator_orcid}
            onChange={(e) =>
              onChangeMetadata({
                ...metadata,
                creator_orcid: e.target.value,
              })
            }
            aria-invalid={!!orcidError}
          />
          {orcidError && (
            <p className="text-xs text-destructive">{orcidError}</p>
          )}
        </div>
      </div>

      <RegistryLicenseField
        license={metadata.license_id}
        onChange={(license_id) =>
          onChangeMetadata({
            ...metadata,
            license_id,
            license_iri:
              DEFAULT_LICENSE_IRIS[license_id] ??
              `https://spdx.org/licenses/${license_id}`,
          })
        }
        onSelectLicense={(lic) =>
          onChangeMetadata({
            ...metadata,
            license_id: lic.id,
            license_iri: lic.license_iri,
          })
        }
      />

      <div className="space-y-1.5">
        <Label htmlFor="wiz-description">Description (optional)</Label>
        <Textarea
          id="wiz-description"
          rows={2}
          placeholder="Brief description of the source dataset and how these mappings were curated..."
          value={metadata.mapping_set_description}
          onChange={(e) =>
            onChangeMetadata({
              ...metadata,
              mapping_set_description: e.target.value,
            })
          }
        />
      </div>

      <div className="space-y-2.5 rounded-md border border-border p-3">
        <p className="text-xs font-medium">Conversion options</p>
        <label className="flex items-start gap-2.5 text-xs">
          <Checkbox
            checked={options.skipIncompleteRows}
            onCheckedChange={(checked) =>
              onChangeOptions({
                ...options,
                skipIncompleteRows: checked === true,
              })
            }
          />
          <span>
            Skip rows missing a required value (e.g. unmapped rows with an empty
            target concept ID)
          </span>
        </label>
        <label className="flex items-start gap-2.5 text-xs">
          <Checkbox
            checked={options.deduplicateAssertions}
            onCheckedChange={(checked) =>
              onChangeOptions({
                ...options,
                deduplicateAssertions: checked === true,
              })
            }
          />
          <span>
            Deduplicate identical mapping assertions (the Registry rejects
            duplicate subject–predicate–object–justification rows)
          </span>
        </label>
      </div>
    </div>
  );
}
