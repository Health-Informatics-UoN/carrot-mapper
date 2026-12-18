"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, CloudUpload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import {
  DEFAULT_PUBLISH_LICENSE,
  SSSOM_UPLOAD_MAX_BYTES,
} from "@/constants/mapping-registry";
import { DEFAULT_LICENSE_IRIS } from "@/lib/registry/sssom-wizard-constants";
import {
  applyUsagiPreset,
  autoDetectMappings,
  buildSssomTsv,
  isValidHttpUri,
  isValidSetVersion,
  slugifyFileName,
  type ConversionOptions,
  type WizardColumnMappings,
  type WizardMetadata,
} from "@/lib/registry/sssom-wizard-builder";
import {
  parseDelimitedText,
  type DelimiterChoice,
  type ParsedTable,
} from "@/lib/registry/sssom-wizard-parser";
import { cn } from "@/lib/utils";
import { SssomWizardStepMapping } from "./SssomWizardStepMapping";
import { SssomWizardStepMetadata } from "./SssomWizardStepMetadata";
import { SssomWizardStepReview } from "./SssomWizardStepReview";
import { SssomWizardStepUpload } from "./SssomWizardStepUpload";

interface Props {
  setUri?: string;
  latestVersion?: string | null;
  onCancel: () => void;
  /** Hands the client-generated `.sssom.tsv` File directly to SssomUploadForm. */
  onUseGeneratedFile: (file: File) => void;
}

const STEPS = [
  { id: 0, label: "1. Load TSV/CSV" },
  { id: 1, label: "2. Map columns" },
  { id: 2, label: "3. Set metadata" },
  { id: 3, label: "4. Review & convert" },
] as const;

const MAX_SIZE_MB = Math.floor(SSSOM_UPLOAD_MAX_BYTES / 1024 / 1024);

function nextSuggestedVersion(latestVersion?: string | null): string {
  if (!latestVersion) return "1.0.0";
  const parts = latestVersion.split(".");
  if (parts.length === 3 && parts.every((p) => /^\d+$/.test(p))) {
    return `${parts[0]}.${Number(parts[1]) + 1}.0`;
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Client-side wizard that parses a user's TSV/CSV file, helps them map columns
 * and prefixes to SSSOM slots, generates a valid `.sssom.tsv` file in the
 * browser, and hands it to the standard Registry upload form.
 */
export function SssomBuilderWizard({
  setUri,
  latestVersion,
  onCancel,
  onUseGeneratedFile,
}: Props) {
  const [step, setStep] = useState(0);
  const [rawText, setRawText] = useState("");
  const [sourceFileName, setSourceFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const [delimiterChoice, setDelimiterChoice] =
    useState<DelimiterChoice>("auto");

  const [parsed, setParsed] = useState<ParsedTable | null>(null);
  const [mappings, setMappings] = useState<WizardColumnMappings | null>(null);
  const [metadata, setMetadata] = useState<WizardMetadata>(() => ({
    mapping_set_id: setUri ?? "",
    mapping_set_title: "",
    mapping_set_version: nextSuggestedVersion(latestVersion),
    mapping_set_description: "",
    license_id: DEFAULT_PUBLISH_LICENSE,
    license_iri:
      DEFAULT_LICENSE_IRIS[DEFAULT_PUBLISH_LICENSE] ??
      `https://spdx.org/licenses/${DEFAULT_PUBLISH_LICENSE}`,
    creator_orcid: "",
  }));
  const [options, setOptions] = useState<ConversionOptions>({
    skipIncompleteRows: true,
    deduplicateAssertions: true,
  });

  const handleChooseFile = async (file: File) => {
    setFileError("");
    if (file.size === 0) {
      setFileError("The chosen file is empty.");
      return;
    }
    if (file.size > SSSOM_UPLOAD_MAX_BYTES) {
      setFileError(`The file must be ${MAX_SIZE_MB}MB or smaller.`);
      return;
    }

    try {
      const text = await file.text();
      const table = parseDelimitedText(text, delimiterChoice);
      if (table.headers.length === 0 || table.rows.length === 0) {
        setFileError(
          "Could not find a header row and at least one data row in this file.",
        );
        return;
      }

      setRawText(text);
      setSourceFileName(file.name);
      setParsed(table);
      setMappings(autoDetectMappings(table));

      const slug = slugifyFileName(file.name);
      setMetadata((prev) => ({
        ...prev,
        mapping_set_id:
          setUri ||
          prev.mapping_set_id ||
          `https://example.org/mapping-sets/${slug}`,
        mapping_set_title:
          prev.mapping_set_title ||
          file.name.replace(/\.(sssom\.tsv|tsv|csv|txt)$/i, ""),
      }));
    } catch {
      setFileError("Could not read the file as UTF-8 text.");
    }
  };

  const handleChangeDelimiter = (choice: DelimiterChoice) => {
    setDelimiterChoice(choice);
    if (!rawText) return;
    const table = parseDelimitedText(rawText, choice);
    setParsed(table);
    setMappings(autoDetectMappings(table));
  };

  const conversionResult = useMemo(() => {
    if (step !== 3 || !parsed || !mappings) return null;
    return buildSssomTsv(parsed, mappings, metadata, options);
  }, [step, parsed, mappings, metadata, options]);

  const canAdvanceFromStep = (current: number): boolean => {
    if (current === 0) {
      return !!parsed && parsed.headers.length > 0 && parsed.rows.length > 0;
    }
    if (current === 1) {
      if (!mappings) return false;
      const hasPredicate =
        mappings.predicate_id.mode === "constant"
          ? !!mappings.predicate_id.constantValue
          : !!mappings.predicate_id.column;
      const hasJustification =
        mappings.mapping_justification.mode === "constant"
          ? !!mappings.mapping_justification.constantValue
          : !!mappings.mapping_justification.column;
      return (
        !!mappings.subject_id &&
        !!mappings.object_id &&
        hasPredicate &&
        hasJustification
      );
    }
    if (current === 2) {
      return (
        isValidHttpUri(metadata.mapping_set_id) &&
        metadata.mapping_set_title.trim().length > 0 &&
        isValidSetVersion(metadata.mapping_set_version) &&
        metadata.license_iri.trim().length > 0
      );
    }
    return false;
  };

  const handleDownload = () => {
    if (!conversionResult) return;
    const blob = new Blob([conversionResult.tsv], {
      type: "text/tab-separated-values;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = conversionResult.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleUseInUploadForm = () => {
    if (!conversionResult || !conversionResult.ok) return;
    const generatedFile = new File(
      [conversionResult.tsv],
      conversionResult.fileName,
      { type: "text/tab-separated-values" },
    );
    onUseGeneratedFile(generatedFile);
  };

  return (
    <div className="space-y-5">
      {/* Stepper indicator */}
      <nav aria-label="SSSOM builder steps" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {STEPS.map((item) => {
          const isCurrent = step === item.id;
          const isCompleted = step > item.id;
          const clickable = item.id < step;
          return (
            <button
              key={item.id}
              type="button"
              disabled={!clickable}
              onClick={() => clickable && setStep(item.id)}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                isCurrent &&
                  "border-primary bg-primary/10 text-primary",
                isCompleted &&
                  "cursor-pointer border-green-600/30 bg-green-600/5 text-green-700 hover:bg-green-600/10 dark:text-green-500",
                !isCurrent &&
                  !isCompleted &&
                  "cursor-default border-border text-muted-foreground",
              )}
            >
              {isCompleted && <CheckCircle2 className="size-3.5 shrink-0" />}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Step body */}
      {step === 0 && (
        <SssomWizardStepUpload
          sourceFileName={sourceFileName}
          fileError={fileError}
          delimiterChoice={delimiterChoice}
          parsed={parsed}
          onChooseFile={handleChooseFile}
          onChangeDelimiter={handleChangeDelimiter}
        />
      )}

      {step === 1 && parsed && mappings && (
        <SssomWizardStepMapping
          parsed={parsed}
          mappings={mappings}
          onChange={setMappings}
          onApplyUsagiPreset={() => setMappings(applyUsagiPreset(parsed))}
        />
      )}

      {step === 2 && (
        <SssomWizardStepMetadata
          metadata={metadata}
          options={options}
          lockedSetUri={setUri}
          latestVersion={latestVersion}
          onChangeMetadata={setMetadata}
          onChangeOptions={setOptions}
        />
      )}

      {step === 3 && conversionResult && (
        <SssomWizardStepReview
          result={conversionResult}
          onDownload={handleDownload}
        />
      )}

      {/* Footer navigation */}
      <DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 sm:justify-between">
        <div>
          {step > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              <ArrowLeft className="size-4" />
              Back
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {step < 3 ? (
            <Button
              type="button"
              disabled={!canAdvanceFromStep(step)}
              onClick={() => setStep((s) => Math.min(3, s + 1))}
            >
              Next
              <ArrowRight className="size-4" />
            </Button>
          ) : (
            <Button
              type="button"
              disabled={!conversionResult?.ok}
              onClick={handleUseInUploadForm}
            >
              <CloudUpload className="size-4" />
              Validate &amp; continue to upload
            </Button>
          )}
        </div>
      </DialogFooter>
    </div>
  );
}
