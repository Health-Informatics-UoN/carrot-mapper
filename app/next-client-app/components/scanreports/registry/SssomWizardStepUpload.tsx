"use client";

import { AlertCircle, FileSpreadsheet, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  WIZARD_ACCEPT,
  WIZARD_PREVIEW_ROW_LIMIT,
} from "@/lib/registry/sssom-wizard-constants";
import type {
  DelimiterChoice,
  ParsedTable,
} from "@/lib/registry/sssom-wizard-parser";

interface Props {
  sourceFileName: string;
  fileError: string;
  delimiterChoice: DelimiterChoice;
  parsed: ParsedTable | null;
  onChooseFile: (file: File) => void;
  onChangeDelimiter: (choice: DelimiterChoice) => void;
}

export function SssomWizardStepUpload({
  sourceFileName,
  fileError,
  delimiterChoice,
  parsed,
  onChooseFile,
  onChangeDelimiter,
}: Props) {
  const previewRows = parsed
    ? parsed.rows.slice(0, WIZARD_PREVIEW_ROW_LIMIT)
    : [];

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
        <p className="flex items-start gap-2">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            Upload any tab-separated (<code>.tsv</code>) or comma-separated (
            <code>.csv</code>) mapping table—no CURIE map or SSSOM header
            required. Your file is parsed entirely in your browser until you
            choose to validate and publish the generated SSSOM file.
          </span>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="sssom-wizard-source-file">
            Data file (TSV or CSV) <RequiredIndicator />
          </Label>
          <Input
            id="sssom-wizard-source-file"
            type="file"
            accept={WIZARD_ACCEPT}
            onChange={(event) => {
              const chosen = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (chosen) onChooseFile(chosen);
            }}
            aria-invalid={!!fileError}
          />
          {sourceFileName && !fileError && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <FileSpreadsheet className="size-3.5" />
              Loaded <span className="font-medium text-foreground">{sourceFileName}</span>
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="sssom-wizard-delimiter">Delimiter</Label>
          <Select
            value={delimiterChoice}
            onValueChange={(value) =>
              onChangeDelimiter(value as DelimiterChoice)
            }
          >
            <SelectTrigger id="sssom-wizard-delimiter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">
                Auto-detect
                {parsed
                  ? ` (${parsed.delimiter === "\t" ? "Tab" : "Comma"})`
                  : ""}
              </SelectItem>
              <SelectItem value={"\t"}>Tab (TSV)</SelectItem>
              <SelectItem value=",">Comma (CSV)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {fileError && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{fileError}</AlertDescription>
        </Alert>
      )}

      {parsed && parsed.headers.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-medium">
              Preview (first {previewRows.length} of{" "}
              {parsed.rows.length.toLocaleString()} rows)
            </h4>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">
                {parsed.headers.length} columns
              </Badge>
              <Badge variant="secondary">
                {parsed.rows.length.toLocaleString()} rows
              </Badge>
              <Badge variant="outline">
                {parsed.delimiter === "\t" ? "TSV (tab)" : "CSV (comma)"}
              </Badge>
              {parsed.skippedCommentLines > 0 && (
                <Badge variant="outline">
                  {parsed.skippedCommentLines} # header lines skipped
                </Badge>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-auto rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-xs text-muted-foreground">
                    #
                  </TableHead>
                  {parsed.headers.map((header) => (
                    <TableHead
                      key={header}
                      className="whitespace-nowrap text-xs font-semibold"
                    >
                      {header}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {previewRows.map((row, rowIdx) => (
                  <TableRow key={rowIdx}>
                    <TableCell className="text-xs text-muted-foreground">
                      {rowIdx + 1}
                    </TableCell>
                    {parsed.headers.map((header, colIdx) => (
                      <TableCell
                        key={`${rowIdx}-${header}`}
                        className="max-w-48 truncate text-xs"
                        title={row[colIdx] ?? ""}
                      >
                        {row[colIdx] || (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
