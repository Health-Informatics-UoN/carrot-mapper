"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, CloudUpload, Save } from "lucide-react";
import { toast } from "sonner";
import {
  uploadSssomToRegistry,
  validateSssomUpload,
  type PublishStatus,
  type RegistryPublishJob,
} from "@/api/registry";
import { Tooltips } from "@/components/core/Tooltips";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import {
  REGISTRY_TERMS_VERSION,
  SSSOM_UPLOAD_ACCEPT,
  SSSOM_UPLOAD_EXTENSIONS,
  SSSOM_UPLOAD_FILE_FIELD,
  SSSOM_UPLOAD_MAX_BYTES,
} from "@/constants/mapping-registry";
import type { SssomUploadCheck } from "@/types/mapping-registry";
import { PublishConsequences } from "./PublishConsequences";
import { RegistryStatusField } from "./RegistryStatusField";
import { RegistryTermsField } from "./RegistryTermsField";
import { SssomUploadPreview } from "./SssomUploadPreview";

/* ---- Interfaces & Constants ---- */

interface Props {
  /** The set a new version is uploaded to, on that set's page. */
  setUri?: string;
  /** That set's latest version, shown next to the file's. */
  latestVersion?: string | null;
  /** Optional SSSOM file pre-built by the client-side TSV-to-SSSOM wizard. */
  initialFile?: File | null;
  onCancel: () => void;
  onPublished: (job: RegistryPublishJob, status: PublishStatus) => void;
}

const MAX_SIZE_MB = Math.floor(SSSOM_UPLOAD_MAX_BYTES / 1024 / 1024);
const TERMS_REQUIRED = "You must accept the Registry Terms to publish.";

// A problem the form can see before asking the API, else null.
function fileProblem(file: File): string | null {
  const name = file.name.toLowerCase();
  if (!SSSOM_UPLOAD_EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return `The file must be an SSSOM TSV file (${SSSOM_UPLOAD_EXTENSIONS.join(", ")}).`;
  }
  if (file.size === 0) return "The file is empty.";
  if (file.size > SSSOM_UPLOAD_MAX_BYTES) {
    return `The file must be ${MAX_SIZE_MB}MB or smaller.`;
  }
  return null;
}

/**
 * Form for uploading an SSSOM file to the Registry, as a new mapping set or
 * (on a set's page) a new version of it.
 *
 * The Registry takes the set's title, version, licence and description from
 * the file, so the form checks the file as soon as it is chosen and shows
 * what it says; the uploader picks only the status and accepts the terms.
 */
export function SssomUploadForm({
  setUri,
  latestVersion,
  initialFile,
  onCancel,
  onPublished,
}: Props) {
  const [file, setFile] = useState<File | null>(() => initialFile ?? null);
  const [fileError, setFileError] = useState(() =>
    initialFile ? (fileProblem(initialFile) ?? "") : "",
  );
  const [check, setCheck] = useState<SssomUploadCheck | null>(null);
  const [checking, setChecking] = useState(() =>
    Boolean(initialFile && !fileProblem(initialFile)),
  );
  const [status, setStatus] = useState<PublishStatus>("PUBLISHED");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsError, setTermsError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  // Only the latest file's check counts, if files are chosen in quick succession.
  const checkRequest = useRef(0);

  // On a set's page, the file must be a version of that set.
  const wrongSet =
    setUri && check?.set_uri && check.set_uri !== setUri
      ? `This file is for another mapping set (${check.set_uri}). To add a version to this set, set the file's mapping_set_id to ${setUri}.`
      : undefined;
  const ready = !!file && !!check?.valid && !wrongSet && !checking;

  const chooseFile = async (chosen: File) => {
    const requestId = ++checkRequest.current;
    setFile(chosen);
    setCheck(null);
    setSubmitError("");
    setFileError("");
    setChecking(false);

    const problem = fileProblem(chosen);
    if (problem) {
      setFileError(problem);
      return;
    }

    setChecking(true);
    const formData = new FormData();
    formData.append(SSSOM_UPLOAD_FILE_FIELD, chosen);
    const result = await validateSssomUpload(formData).catch(() => null);
    if (requestId !== checkRequest.current) return;
    setChecking(false);
    if (result?.ok) setCheck(result.check);
    else if (result?.check) setCheck(result.check);
    else setFileError(result?.message ?? "Could not check the SSSOM file.");
  };

  // When mounted with a wizard-generated file, run the backend validation check.
  useEffect(() => {
    if (!initialFile || fileProblem(initialFile)) return;
    const requestId = ++checkRequest.current;
    const formData = new FormData();
    formData.append(SSSOM_UPLOAD_FILE_FIELD, initialFile);
    void validateSssomUpload(formData)
      .catch(() => null)
      .then((result) => {
        if (requestId !== checkRequest.current) return;
        setChecking(false);
        if (result?.ok) setCheck(result.check);
        else if (result?.check) setCheck(result.check);
        else setFileError(result?.message ?? "Could not check the SSSOM file.");
      });
  }, [initialFile]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!acceptTerms) {
      setTermsError(TERMS_REQUIRED);
      return;
    }
    if (!file || !ready) return;

    setSubmitting(true);
    setSubmitError("");
    const formData = new FormData();
    formData.append(SSSOM_UPLOAD_FILE_FIELD, file);
    formData.append("status", status);
    formData.append("accept_terms", "true");
    formData.append("terms_version", REGISTRY_TERMS_VERSION);

    try {
      const result = await uploadSssomToRegistry(formData);
      if (!result.ok) {
        // e.g. the version was taken since the check: show the new issues.
        if (result.check) setCheck(result.check);
        setSubmitError(result.message);
        return;
      }
      toast.success(
        status === "DRAFT"
          ? `Draft of version ${result.job.set_version} queued.`
          : `Publication of version ${result.job.set_version} queued.`,
        { description: `Import job: ${result.job.import_job_id}` },
      );
      onPublished(result.job, status);
    } catch {
      setSubmitError("Could not upload the SSSOM file. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {submitError && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      )}

      {/* The file, checked as soon as it is chosen. */}
      <section className="space-y-3 border-b border-border pb-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="registry-sssom-file">
              SSSOM file <RequiredIndicator />
            </Label>
            <Tooltips
              content={`A mapping set in SSSOM TSV format. Its metadata must include mapping_set_id, mapping_set_version, mapping_set_title and license. Max ${MAX_SIZE_MB}MB.`}
              link="https://mapping-commons.github.io/sssom/spec-formats-tsv/"
              side="right"
            />
          </div>
          <Input
            id="registry-sssom-file"
            name={SSSOM_UPLOAD_FILE_FIELD}
            type="file"
            accept={SSSOM_UPLOAD_ACCEPT}
            disabled={submitting}
            onChange={(event) => {
              const chosen = event.currentTarget.files?.[0] ?? null;
              // Clear the input, so choosing the same file again (e.g. after
              // editing it) fires onChange and the file is read and checked anew.
              event.currentTarget.value = "";
              if (chosen) chooseFile(chosen);
            }}
            aria-required="true"
            aria-invalid={!!fileError}
            aria-describedby={
              fileError ? "registry-sssom-file-error" : undefined
            }
          />
          {/* The input is cleared after each choice, so name the file here. */}
          {file && (
            <p className="text-xs text-muted-foreground">
              The last chosen file{" "}
              <span className="font-medium">{file.name}</span> has the following
              validation results:
            </p>
          )}
          {fileError && (
            <p
              id="registry-sssom-file-error"
              role="alert"
              className="text-xs text-destructive"
            >
              {fileError}
            </p>
          )}
        </div>

        <SssomUploadPreview
          check={check}
          checking={checking}
          formIssue={wrongSet}
          latestVersion={setUri ? latestVersion : null}
        />
      </section>

      <RegistryStatusField status={status} onChange={setStatus} />

      {/* What publishing means, then the publisher accepts the terms. */}
      <section className="space-y-4">
        <PublishConsequences version={check?.set_version || null} />
        <RegistryTermsField
          accepted={acceptTerms}
          onChange={(value) => {
            setAcceptTerms(value);
            setTermsError(value ? "" : TERMS_REQUIRED);
          }}
          validationError={termsError || undefined}
          licenceSource="file"
        />
      </section>

      <DialogFooter className="gap-2 border-t border-border pt-5">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>

        {/* Only a file that passed the check can be uploaded. */}
        <Button type="submit" disabled={submitting || !ready}>
          {status === "DRAFT" ? (
            <Save className="size-4" />
          ) : (
            <CloudUpload className="size-4" />
          )}
          {submitting
            ? "Uploading..."
            : status === "DRAFT"
              ? "Upload as draft"
              : "Upload and publish"}
        </Button>
      </DialogFooter>
    </form>
  );
}
