"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  JUSTIFICATION_OPTIONS,
  KNOWN_PREFIX_OPTIONS,
  PREDICATE_OPTIONS,
  WIZARD_LIVE_TRANSFORM_PREVIEW_ROWS,
  type ControlledOption,
} from "@/lib/registry/sssom-wizard-constants";
import {
  buildSssomTsv,
  isUsagiExport,
  type ConstantOrColumnMapping,
  type IdPrefixConfig,
  type IdPrefixMode,
  type WizardColumnMappings,
} from "@/lib/registry/sssom-wizard-builder";
import type { ParsedTable } from "@/lib/registry/sssom-wizard-parser";

const NONE_VALUE = "__NONE__";

interface Props {
  parsed: ParsedTable;
  mappings: WizardColumnMappings;
  onChange: (next: WizardColumnMappings) => void;
  onApplyUsagiPreset: () => void;
}

function ColumnSelect({
  id,
  headers,
  value,
  placeholder = "Not mapped",
  onChange,
}: {
  id: string;
  headers: string[];
  value: string;
  placeholder?: string;
  onChange: (col: string) => void;
}) {
  return (
    <Select
      value={value || NONE_VALUE}
      onValueChange={(v) => onChange(v === NONE_VALUE ? "" : v)}
    >
      <SelectTrigger id={id} className="h-9 text-xs">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE_VALUE}>{placeholder}</SelectItem>
        {headers.map((header) => (
          <SelectItem key={header} value={header}>
            {header}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PrefixConfigRow({
  label,
  headers,
  config,
  onChange,
}: {
  label: string;
  headers: string[];
  config: IdPrefixConfig;
  onChange: (next: IdPrefixConfig) => void;
}) {
  return (
    <div className="space-y-2 rounded-md bg-muted/40 p-2.5">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">
            {label} prefix / CURIE handling
          </Label>
          <Select
            value={config.mode}
            onValueChange={(mode) =>
              onChange({ ...config, mode: mode as IdPrefixMode })
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="known-prefix">
                Add a standard vocabulary prefix
              </SelectItem>
              <SelectItem value="already-curie">
                Values are already CURIEs (prefix:code)
              </SelectItem>
              <SelectItem value="vocab-column">
                Take vocabulary prefix from another column
              </SelectItem>
              <SelectItem value="custom-prefix">
                Define a custom prefix &amp; namespace URI
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {config.mode === "known-prefix" && (
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              Vocabulary prefix
            </Label>
            <Select
              value={config.knownPrefix}
              onValueChange={(knownPrefix) =>
                onChange({ ...config, knownPrefix })
              }
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KNOWN_PREFIX_OPTIONS.map((opt) => (
                  <SelectItem key={opt.prefix} value={opt.prefix}>
                    <span className="font-mono">{opt.prefix}:</span>{" "}
                    <span className="text-muted-foreground">{opt.label}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {config.mode === "vocab-column" && (
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              Vocabulary column
            </Label>
            <ColumnSelect
              id={`${label}-vocab-col`}
              headers={headers}
              value={config.vocabColumn}
              placeholder="Choose vocabulary column..."
              onChange={(vocabColumn) => onChange({ ...config, vocabColumn })}
            />
          </div>
        )}
      </div>

      {config.mode === "custom-prefix" && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Prefix</Label>
            <Input
              className="h-8 text-xs"
              placeholder="e.g. my_tre"
              value={config.customPrefix}
              onChange={(e) =>
                onChange({ ...config, customPrefix: e.target.value })
              }
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs text-muted-foreground">
              Namespace URI (ending in / or #)
            </Label>
            <Input
              className="h-8 text-xs"
              placeholder="e.g. https://example.org/codes/"
              value={config.customNamespace}
              onChange={(e) =>
                onChange({ ...config, customNamespace: e.target.value })
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ConstantOrColumnRow({
  id,
  title,
  help,
  headers,
  options,
  value,
  onChange,
}: {
  id: string;
  title: string;
  help: string;
  headers: string[];
  options: ControlledOption[];
  value: ConstantOrColumnMapping;
  onChange: (next: ConstantOrColumnMapping) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Label htmlFor={id} className="text-sm font-medium">
            {title} <RequiredIndicator />
          </Label>
          <p className="text-xs text-muted-foreground">{help}</p>
        </div>
        <Select
          value={value.mode}
          onValueChange={(mode) =>
            onChange({ ...value, mode: mode as "constant" | "column" })
          }
        >
          <SelectTrigger className="h-8 w-44 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="constant">Same value for all rows</SelectItem>
            <SelectItem value="column">Read from a column</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {value.mode === "constant" ? (
        <Select
          value={value.constantValue}
          onValueChange={(constantValue) =>
            onChange({ ...value, constantValue })
          }
        >
          <SelectTrigger id={id} className="h-9 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((opt) => (
              <SelectItem key={opt.id} value={opt.id} className="py-1.5">
                <span className="flex flex-col">
                  <span className="font-medium">{opt.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {opt.description}
                  </span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <ColumnSelect
          id={id}
          headers={headers}
          value={value.column}
          placeholder="Choose a column..."
          onChange={(column) => onChange({ ...value, column })}
        />
      )}
    </div>
  );
}

export function SssomWizardStepMapping({
  parsed,
  mappings,
  onChange,
  onApplyUsagiPreset,
}: Props) {
  const [showOptional, setShowOptional] = useState(false);
  const usagiDetected = useMemo(
    () => isUsagiExport(parsed.headers),
    [parsed.headers],
  );

  // Live preview of the first 5 rows transformed with the current mappings.
  const samplePreview = useMemo(() => {
    const sampleTable: ParsedTable = {
      ...parsed,
      rows: parsed.rows.slice(0, WIZARD_LIVE_TRANSFORM_PREVIEW_ROWS),
    };
    return buildSssomTsv(
      sampleTable,
      mappings,
      {
        mapping_set_id: "https://example.org/preview",
        mapping_set_title: "Preview",
        mapping_set_version: "1.0.0",
        mapping_set_description: "",
        license_id: "CC0-1.0",
        license_iri: "https://spdx.org/licenses/CC0-1.0",
        creator_orcid: "",
      },
      { skipIncompleteRows: true, deduplicateAssertions: false },
    );
  }, [parsed, mappings]);

  return (
    <div className="space-y-4">
      {usagiDetected && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 p-3">
          <p className="text-xs">
            <span className="font-medium">OHDSI Usagi format detected.</span>{" "}
            Apply the Usagi preset to map <code>sourceCode</code>,{" "}
            <code>sourceName</code>, <code>conceptId</code>,{" "}
            <code>conceptName</code>, and <code>matchScore</code> automatically.
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onApplyUsagiPreset}
          >
            <Sparkles className="size-3.5" />
            Apply Usagi preset
          </Button>
        </div>
      )}

      {/* Required: Subject (source) & Object (target) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2.5 rounded-md border border-border p-3">
          <div>
            <Label htmlFor="map-subject-id" className="text-sm font-medium">
              Source identifier (<code>subject_id</code>) <RequiredIndicator />
            </Label>
            <p className="text-xs text-muted-foreground">
              The source code, field name, or local term ID being mapped.
            </p>
          </div>
          <ColumnSelect
            id="map-subject-id"
            headers={parsed.headers}
            value={mappings.subject_id}
            placeholder="Select source ID column..."
            onChange={(subject_id) => onChange({ ...mappings, subject_id })}
          />
          <PrefixConfigRow
            label="Source"
            headers={parsed.headers}
            config={mappings.subjectPrefix}
            onChange={(subjectPrefix) =>
              onChange({ ...mappings, subjectPrefix })
            }
          />
          <div className="space-y-1">
            <Label htmlFor="map-subject-label" className="text-xs font-medium">
              Source label (<code>subject_label</code>, recommended)
            </Label>
            <ColumnSelect
              id="map-subject-label"
              headers={parsed.headers}
              value={mappings.subject_label}
              placeholder="Defaults to source ID value"
              onChange={(subject_label) =>
                onChange({ ...mappings, subject_label })
              }
            />
          </div>
        </div>

        <div className="space-y-2.5 rounded-md border border-border p-3">
          <div>
            <Label htmlFor="map-object-id" className="text-sm font-medium">
              Target concept ID (<code>object_id</code>) <RequiredIndicator />
            </Label>
            <p className="text-xs text-muted-foreground">
              The standard concept code (e.g. OMOP concept_id) it maps to.
            </p>
          </div>
          <ColumnSelect
            id="map-object-id"
            headers={parsed.headers}
            value={mappings.object_id}
            placeholder="Select target ID column..."
            onChange={(object_id) => onChange({ ...mappings, object_id })}
          />
          <PrefixConfigRow
            label="Target"
            headers={parsed.headers}
            config={mappings.objectPrefix}
            onChange={(objectPrefix) => onChange({ ...mappings, objectPrefix })}
          />
          <div className="space-y-1">
            <Label htmlFor="map-object-label" className="text-xs font-medium">
              Target label (<code>object_label</code>, recommended)
            </Label>
            <ColumnSelect
              id="map-object-label"
              headers={parsed.headers}
              value={mappings.object_label}
              placeholder="Not mapped"
              onChange={(object_label) =>
                onChange({ ...mappings, object_label })
              }
            />
          </div>
        </div>
      </div>

      {/* Required: Predicate & Justification */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <ConstantOrColumnRow
          id="map-predicate-id"
          title="Relationship (predicate_id)"
          help="How closely the source term matches the target concept."
          headers={parsed.headers}
          options={PREDICATE_OPTIONS}
          value={mappings.predicate_id}
          onChange={(predicate_id) => onChange({ ...mappings, predicate_id })}
        />
        <ConstantOrColumnRow
          id="map-justification"
          title="Justification (mapping_justification)"
          help="How these mappings were created or verified."
          headers={parsed.headers}
          options={JUSTIFICATION_OPTIONS}
          value={mappings.mapping_justification}
          onChange={(mapping_justification) =>
            onChange({ ...mappings, mapping_justification })
          }
        />
      </div>

      {/* Collapsible optional SSSOM columns */}
      <div className="rounded-md border border-border">
        <button
          type="button"
          className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium hover:bg-muted/40"
          onClick={() => setShowOptional((prev) => !prev)}
        >
          <span className="flex items-center gap-1.5">
            {showOptional ? (
              <ChevronDown className="size-4" />
            ) : (
              <ChevronRight className="size-4" />
            )}
            Optional SSSOM columns (category, versions, confidence, comment)
          </span>
          <Badge variant="outline" className="text-[11px]">
            {[
              mappings.object_category,
              mappings.subject_source_version,
              mappings.object_source_version,
              mappings.confidence,
              mappings.mapping_date,
              mappings.comment,
              mappings.other,
            ].filter(Boolean).length}{" "}
            mapped
          </Badge>
        </button>

        {showOptional && (
          <div className="grid grid-cols-1 gap-3 border-t border-border p-3 sm:grid-cols-3">
            {(
              [
                ["object_category", "Target domain / category"],
                ["subject_source_version", "Source vocabulary version"],
                ["object_source_version", "Target vocabulary version"],
                ["confidence", "Confidence (0 to 1)"],
                ["mapping_date", "Mapping date (YYYY-MM-DD)"],
                ["comment", "Comment / curator notes"],
                ["other", "Other (key:value pairs)"],
              ] as const
            ).map(([slot, label]) => (
              <div key={slot} className="space-y-1">
                <Label htmlFor={`opt-${slot}`} className="text-xs">
                  {label}{" "}
                  <span className="font-mono text-[11px] text-muted-foreground">
                    ({slot})
                  </span>
                </Label>
                <ColumnSelect
                  id={`opt-${slot}`}
                  headers={parsed.headers}
                  value={mappings[slot]}
                  onChange={(col) => onChange({ ...mappings, [slot]: col })}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live SSSOM output preview */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-medium text-muted-foreground">
            Live SSSOM preview (first {samplePreview.previewRows.length} valid
            sample rows)
          </h4>
          {Object.keys(samplePreview.curieMap).length > 0 && (
            <div className="flex flex-wrap gap-1">
              {Object.keys(samplePreview.curieMap)
                .sort()
                .map((prefix) => (
                  <Badge
                    key={prefix}
                    variant="secondary"
                    className="font-mono text-[10px]"
                  >
                    {prefix}:
                  </Badge>
                ))}
            </div>
          )}
        </div>

        <div className="overflow-auto rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">subject_id</TableHead>
                <TableHead className="text-xs">subject_label</TableHead>
                <TableHead className="text-xs">predicate_id</TableHead>
                <TableHead className="text-xs">object_id</TableHead>
                <TableHead className="text-xs">object_label</TableHead>
                <TableHead className="text-xs">mapping_justification</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {samplePreview.previewRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-4 text-center text-xs text-muted-foreground"
                  >
                    Map source and target identifier columns above to preview
                    the SSSOM output.
                  </TableCell>
                </TableRow>
              ) : (
                samplePreview.previewRows.map((row, idx) => (
                  <TableRow key={idx}>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {row.subject_id}
                    </TableCell>
                    <TableCell className="max-w-36 truncate text-xs">
                      {row.subject_label}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {row.predicate_id}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {row.object_id}
                    </TableCell>
                    <TableCell className="max-w-36 truncate text-xs">
                      {row.object_label || "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {row.mapping_justification}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
