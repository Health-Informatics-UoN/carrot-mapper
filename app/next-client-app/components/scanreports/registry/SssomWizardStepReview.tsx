"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ConversionResult } from "@/lib/registry/sssom-wizard-builder";

interface Props {
  result: ConversionResult;
  onDownload: () => void;
}

export function SssomWizardStepReview({ result, onDownload }: Props) {
  const [showRawPreview, setShowRawPreview] = useState(true);

  const errors = useMemo(
    () => result.issues.filter((i) => i.level === "error"),
    [result.issues],
  );
  const warnings = useMemo(
    () => result.issues.filter((i) => i.level === "warning"),
    [result.issues],
  );

  // Show the full YAML header + header row + first 10 data rows.
  const rawPreviewText = useMemo(() => {
    const lines = result.tsv.split("\n");
    const firstTableLine = lines.findIndex((l) => !l.startsWith("#"));
    const cutoff =
      firstTableLine === -1 ? 25 : Math.min(lines.length, firstTableLine + 12);
    const snippet = lines.slice(0, cutoff).join("\n");
    const remaining = lines.length - cutoff;
    return remaining > 1
      ? `${snippet}\n... (${remaining.toLocaleString()} more lines)`
      : snippet;
  }, [result.tsv]);

  return (
    <div className="space-y-4">
      {/* Status banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
        <div className="space-y-1">
          {result.ok ? (
            <p className="flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-500">
              <CheckCircle2 className="size-4" />
              SSSOM file built client-side ({result.fileName})
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm font-medium text-destructive">
              <AlertCircle className="size-4" />
              {result.stats.errorCount} issue
              {result.stats.errorCount === 1 ? "" : "s"} to fix before uploading
            </p>
          )}
          <div className="flex flex-wrap gap-1.5 pt-1">
            <Badge variant="secondary">
              {result.stats.validRows.toLocaleString()} valid mappings
            </Badge>
            <Badge variant="outline">
              {result.stats.totalInputRows.toLocaleString()} input rows
            </Badge>
            {result.stats.skippedIncompleteRows > 0 && (
              <Badge variant="outline">
                {result.stats.skippedIncompleteRows.toLocaleString()} skipped
                (incomplete)
              </Badge>
            )}
            {result.stats.deduplicatedRows > 0 && (
              <Badge variant="outline">
                {result.stats.deduplicatedRows.toLocaleString()} duplicates
                removed
              </Badge>
            )}
            <Badge variant="outline">
              {Object.keys(result.curieMap).length} CURIE prefixes
            </Badge>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onDownload}
          disabled={result.stats.validRows === 0}
        >
          <Download className="size-4" />
          Download .sssom.tsv
        </Button>
      </div>

      {/* Errors */}
      {errors.length > 0 && (
        <div className="space-y-1.5 rounded-md border border-destructive/40 bg-destructive/5 p-3">
          <p className="text-xs font-medium text-destructive">
            Errors ({result.stats.errorCount})
          </p>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
            {errors.map((issue, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                <span>
                  {issue.rowNumber && (
                    <span className="font-medium">Row {issue.rowNumber}: </span>
                  )}
                  {issue.column && (
                    <span className="font-mono text-[11px]">
                      [{issue.column}]{" "}
                    </span>
                  )}
                  {issue.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Warnings */}
      {warnings.length > 0 && (
        <div className="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
          <p className="text-xs font-medium text-amber-700 dark:text-amber-500">
            Warnings ({result.stats.warningCount})
          </p>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-xs">
            {warnings.map((issue, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                <span>
                  {issue.rowNumber && (
                    <span className="font-medium">Row {issue.rowNumber}: </span>
                  )}
                  {issue.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Raw SSSOM preview */}
      <div className="rounded-md border border-border">
        <button
          type="button"
          className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium hover:bg-muted/40"
          onClick={() => setShowRawPreview((prev) => !prev)}
        >
          <span className="flex items-center gap-1.5">
            {showRawPreview ? (
              <ChevronDown className="size-4" />
            ) : (
              <ChevronRight className="size-4" />
            )}
            Generated SSSOM file preview (metadata block + first 10 rows)
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {result.fileName}
          </span>
        </button>

        {showRawPreview && (
          <pre className="max-h-64 overflow-auto border-t border-border bg-muted/30 p-3 font-mono text-[11px] leading-relaxed">
            {rawPreviewText}
          </pre>
        )}
      </div>

      {result.ok && (
        <p className="text-xs text-muted-foreground">
          Clicking{" "}
          <span className="font-medium text-foreground">
            Validate &amp; continue to upload
          </span>{" "}
          will pass this generated <code>.sssom.tsv</code> file directly into
          the Registry upload form so the server can run its standard metadata
          check before you publish.
        </p>
      )}
    </div>
  );
}
