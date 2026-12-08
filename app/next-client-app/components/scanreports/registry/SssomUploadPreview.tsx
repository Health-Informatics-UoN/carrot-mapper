"use client";

import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  TriangleAlert,
} from "lucide-react";
import { LicenseLink } from "@/components/registry/license-link";
import type {
  SssomUploadCheck,
  ValidationIssue,
} from "@/types/mapping-registry";

/* ---- Interfaces ---- */

interface Props {
  check: SssomUploadCheck | null;
  checking: boolean;
  /** A problem the form found itself, e.g. a file for a different set. */
  formIssue?: string;
  /** The set's latest version, when uploading a new version of it. */
  latestVersion?: string | null;
}

// Where in the file an issue is, e.g. "Line 3 · license".
const issuePlace = (issue: ValidationIssue) =>
  [issue.line ? `Line ${issue.line}` : null, issue.column]
    .filter(Boolean)
    .join(" · ");

function IssueList({
  issues,
  level,
}: {
  issues: ValidationIssue[];
  level: ValidationIssue["level"];
}) {
  if (issues.length === 0) return null;
  const isError = level === "error";
  const Icon = isError ? AlertCircle : TriangleAlert;
  return (
    <div className="space-y-1">
      <p
        className={
          isError
            ? "text-sm font-medium text-destructive"
            : "text-sm font-medium text-amber-700 dark:text-amber-500"
        }
      >
        {issues.length} {isError ? "error" : "warning"}
        {issues.length === 1 ? "" : "s"}
        {isError ? " to fix before uploading" : ""}
      </p>
      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {issues.map((issue, index) => (
          <li
            key={`${issue.code}-${index}`}
            className="flex items-start gap-2 text-xs"
          >
            <Icon
              aria-hidden="true"
              className={
                isError
                  ? "mt-0.5 size-3.5 shrink-0 text-destructive"
                  : "mt-0.5 size-3.5 shrink-0 text-amber-600"
              }
            />
            <span>
              {issuePlace(issue) && (
                <span className="font-medium">{issuePlace(issue)}: </span>
              )}
              {issue.message}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

/**
 * What an uploaded SSSOM file's metadata says (the set's title, version,
 * licence and id, which the Registry takes from the file) and the issues the
 * quick check found in it.
 */
export function SssomUploadPreview({
  check,
  checking,
  formIssue,
  latestVersion,
}: Props) {
  if (checking) {
    return (
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Checking the file...
      </p>
    );
  }
  if (!check) return null;

  const errors = check.issues.filter((issue) => issue.level === "error");
  const warnings = check.issues.filter((issue) => issue.level === "warning");
  const ready = check.valid && !formIssue;

  return (
    <div
      className="space-y-3 rounded-md border border-border p-3"
      role="status"
    >
      {ready && (
        <p className="flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-500">
          <CheckCircle2 className="size-4" aria-hidden="true" />
          The file is ready to upload.
        </p>
      )}

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Title">{check.title || "—"}</Field>
        <Field label="Version">
          {check.set_version || "—"}
          {latestVersion && (
            <span className="text-muted-foreground">
              {" "}
              (latest {latestVersion})
            </span>
          )}
        </Field>
        <Field label="Licence">
          <LicenseLink license={check.license} />
        </Field>
        <Field label="Mapping set ID">{check.set_uri || "—"}</Field>
        {check.description && (
          <div className="sm:col-span-2">
            <Field label="Description">{check.description}</Field>
          </div>
        )}
      </dl>

      <p className="text-xs text-muted-foreground">
        These come from the file&apos;s metadata. To change them, edit the file
        and choose it again.
      </p>

      {formIssue && (
        <p
          role="alert"
          className="flex items-start gap-2 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {formIssue}
        </p>
      )}
      <IssueList issues={errors} level="error" />
      <IssueList issues={warnings} level="warning" />
    </div>
  );
}
