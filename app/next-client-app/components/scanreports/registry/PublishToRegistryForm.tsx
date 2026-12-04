"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Formik } from "formik";
import * as Yup from "yup";
import { AlertCircle, CloudUpload, ExternalLink, Save } from "lucide-react";
import { toast } from "sonner";
import {
  publishCarrotMappingsToRegistry,
  uploadSssomToRegistry,
  type PublishStatus,
  type PublishToRegistryPayload,
  type RegistryPublishJob,
  type RegistryPublishVersions,
  type ReleaseType,
  type SssomUploadPayload,
} from "@/api/registry";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import { Textarea } from "@/components/ui/textarea";
import { MAX_FILE_SIZE_BYTES } from "@/constants";
import {
  DEFAULT_PUBLISH_LICENSE,
  REGISTRY_TERMS_PATH,
  REGISTRY_TERMS_VERSION,
  SSSOM_UPLOAD_ACCEPT,
  SSSOM_UPLOAD_EXTENSIONS,
  SSSOM_UPLOAD_FILE_FIELD,
} from "@/constants/mapping-registry";
import { PublishConsequences } from "./PublishConsequences";
import { RegistryOrcidFields } from "./RegistryOrcidFields";
import { RegistryLicenseField } from "./RegistryLicenseField";
import { RegistryStatusField } from "./RegistryStatusField";
import { RegistryVersionField } from "./RegistryVersionField";
import { Tooltips } from "@/components/core/Tooltips";
import { mappingSetHref } from "@/lib/registry/urls";
import {
  getPublishVersions,
  type RegistryPublishTarget,
} from "@/lib/hooks/useRegistryPublishJob";

/* ---- Interfaces & Constants ---- */

// Props for what is published: a Scan Report's mappings or an SSSOM file.
interface Props {
  target: RegistryPublishTarget;
  onCancel: () => void;
  onPublished: (job: RegistryPublishJob, status: PublishStatus) => void;
}

// Form values used to collect mapping set publication metadata.
interface FormValues {
  title: string;
  description: string;
  releaseType: ReleaseType | "";
  includeAuthorOrcidIds: boolean;
  license: string;
  status: PublishStatus;
  acceptTerms: boolean;
  // The SSSOM file to upload; only used for SSSOM uploads.
  file: File | null;
}

const MAX_FILE_SIZE_MB = MAX_FILE_SIZE_BYTES / 1024 / 1024;

const hasSssomExtension = (name: string) =>
  SSSOM_UPLOAD_EXTENSIONS.some((extension) =>
    name.toLowerCase().endsWith(extension),
  );

// Yup schema for validating required fields and input length.
// The first publish is always 1.0.0, so a release type is only needed after it.
// The title is only entered on the first publish; new versions keep the set's title.
// An SSSOM upload also needs a file within the size limit.
const buildValidationSchema = (isNewVersion: boolean, isUpload: boolean) =>
  Yup.object({
    file: isUpload
      ? Yup.mixed<File>()
          .nullable()
          .required("Choose an SSSOM file to upload.")
          .test(
            "fileType",
            `The file must be an SSSOM TSV file (${SSSOM_UPLOAD_EXTENSIONS.join(", ")}).`,
            (file) => !file || hasSssomExtension(file.name),
          )
          .test(
            "fileSize",
            `The file must be ${MAX_FILE_SIZE_MB}MB or smaller.`,
            (file) => !file || file.size <= MAX_FILE_SIZE_BYTES,
          )
      : Yup.mixed().nullable(),
    title: isNewVersion
      ? Yup.string()
      : Yup.string()
          .trim()
          .max(500, "Title must be 500 characters or fewer.")
          .required("Title is required."),
    releaseType: isNewVersion
      ? Yup.string().required("Choose the kind of release.")
      : Yup.string(),
    license: Yup.string().required("License is required."),
    acceptTerms: Yup.boolean().oneOf(
      [true],
      "You must accept the Registry Terms to publish.",
    ),
  });

// The version this publish creates: 1.0.0 for the first publish, else the
// next version of the chosen release type (null until one is chosen).
const publishVersion = (
  versions: RegistryPublishVersions | null,
  releaseType: ReleaseType | "",
): string | null => {
  if (!versions) return null;
  if (versions.latest_version === null) return versions.next_versions.major;
  return releaseType ? versions.next_versions[releaseType] : null;
};

/**
 * Form for publishing a mapping set to the Registry, from a Scan Report or
 * an uploaded SSSOM file.
 *
 * Collects mapping set metadata, validates user input using Formik and Yup,
 * and submits the publication request to the Registry backend API.
 */
export function PublishToRegistryForm({
  target,
  onCancel,
  onPublished,
}: Props) {
  const isUpload = target.type === "sssom-upload";
  // The set a new version is uploaded to; it's the page the dialog is on.
  const uploadSeriesId =
    target.type === "sssom-upload" ? (target.seriesId ?? null) : null;
  // A primitive dep, so a new target object each render doesn't refetch.
  const targetType = target.type;
  const parentId =
    target.type === "carrot-direct-publish"
      ? target.scanReportId
      : uploadSeriesId;

  // Stores API errors returned during publication.
  const [submitError, setSubmitError] = useState("");

  // The set's latest version and the version each release type would publish.
  const [versions, setVersions] = useState<RegistryPublishVersions | null>(
    null,
  );
  const [versionsLoading, setVersionsLoading] = useState(true);
  const [versionsError, setVersionsError] = useState("");
  const isFirstPublish = versions?.latest_version === null;

  // Fetch the versions when the form mounts.
  // Ignore responses after unmounting to avoid stale state updates.
  useEffect(() => {
    let active = true;
    const current: RegistryPublishTarget =
      targetType === "carrot-direct-publish"
        ? { type: targetType, scanReportId: parentId ?? "" }
        : { type: targetType, seriesId: parentId ?? undefined };
    getPublishVersions(current)
      .then((result) => {
        if (!active) return;
        if (result.ok) setVersions(result.versions);
        else setVersionsError(result.message);
      })
      .catch(() => {
        if (active)
          setVersionsError("Could not load the mapping set's versions.");
      })
      .finally(() => {
        if (active) setVersionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [targetType, parentId]);

  // Upload the SSSOM file with its metadata; resolves to the queued job.
  const submitUpload = (values: FormValues) => {
    // A new version keeps the set's title and description.
    const fields: SssomUploadPayload = {
      title: isFirstPublish ? values.title.trim() : "",
      description: isFirstPublish ? values.description.trim() : "",
      ...(isFirstPublish
        ? {}
        : { release_type: values.releaseType || "major" }),
      license: values.license,
      status: values.status,
      accept_terms: values.acceptTerms,
      terms_version: REGISTRY_TERMS_VERSION,
    };
    const formData = new FormData();
    if (values.file) formData.append(SSSOM_UPLOAD_FILE_FIELD, values.file);
    for (const [key, value] of Object.entries(fields)) {
      formData.append(key, String(value));
    }
    return uploadSssomToRegistry(formData, uploadSeriesId ?? undefined);
  };

  // Publish the Scan Report's mappings; resolves to the queued job.
  const submitScanReport = (reportId: string, values: FormValues) => {
    // Map form values to the backend's expected request structure.
    // Any release type gives 1.0.0 for the first publish.
    const payload: PublishToRegistryPayload = {
      title: values.title.trim(),
      description: values.description.trim(),
      release_type: values.releaseType || "major",
      include_author_orcid_ids: values.includeAuthorOrcidIds,
      license: values.license,
      status: values.status,
      accept_terms: values.acceptTerms,
      terms_version: REGISTRY_TERMS_VERSION,
    };
    return publishCarrotMappingsToRegistry(reportId, payload);
  };

  const handleSubmit = async (values: FormValues) => {
    setSubmitError("");

    try {
      const result =
        target.type === "carrot-direct-publish"
          ? await submitScanReport(target.scanReportId, values)
          : await submitUpload(values);

      // Display the backend error without closing the dialog.
      if (!result.ok) {
        setSubmitError(result.message);
        return;
      }

      // Confirm that the publication job has been queued.
      toast.success(
        values.status === "DRAFT"
          ? `Draft of version ${result.job.set_version} queued.`
          : `Publication of version ${result.job.set_version} queued.`,
        { description: `Import job: ${result.job.import_job_id}` },
      );

      onPublished(result.job, values.status);
    } catch {
      // Handle unexpected request or network failures.
      setSubmitError("Could not start publication. Please try again.");
    }
  };

  return (
    <Formik<FormValues>
      // Initialise form state and apply the Yup validation schema.
      initialValues={{
        title: "",
        description: "",
        releaseType: "",
        includeAuthorOrcidIds: false,
        license: DEFAULT_PUBLISH_LICENSE,
        acceptTerms: false,
        status: "PUBLISHED",
        file: null,
      }}
      validationSchema={buildValidationSchema(!isFirstPublish, isUpload)}
      onSubmit={handleSubmit}
    >
      {({
        values,
        errors,
        touched,
        isSubmitting,
        handleBlur,
        handleChange,
        handleSubmit: submitForm,
        setFieldValue,
      }) => (
        <form onSubmit={submitForm} className="space-y-6">
          {/* Display version loading and publication errors returned by the backend. */}
          {(versionsError || submitError) && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>
                {submitError || versionsError}
              </AlertDescription>
            </Alert>
          )}

          {/* Required SSSOM file, for uploads: a new set or a new version. */}
          {isUpload && (
            <section className="border-b border-border pb-3">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="registry-sssom-file">
                    SSSOM file <RequiredIndicator />
                  </Label>
                  <Tooltips
                    content={`A mapping set in SSSOM TSV format, with its metadata in the YAML header. Max ${MAX_FILE_SIZE_MB}MB.`}
                    link="https://mapping-commons.github.io/sssom/spec-formats-tsv/"
                    side="right"
                  />
                </div>
                <Input
                  id="registry-sssom-file"
                  name="file"
                  type="file"
                  accept={SSSOM_UPLOAD_ACCEPT}
                  onChange={(event) => {
                    setFieldValue(
                      "file",
                      event.currentTarget.files?.[0] ?? null,
                    );
                  }}
                  onBlur={handleBlur}
                  aria-required="true"
                  aria-invalid={!!(touched.file && errors.file)}
                  aria-describedby={
                    touched.file && errors.file
                      ? "registry-sssom-file-error"
                      : undefined
                  }
                />
                {touched.file && errors.file && (
                  <p
                    id="registry-sssom-file-error"
                    className="text-xs text-destructive"
                  >
                    {errors.file}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Mapping set title and description - only required for the first publish. */}
          {isFirstPublish && (
            <section className="space-y-4 border-b border-border pb-3">
              {/* Required mapping set title. */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="registry-title">
                    Title <RequiredIndicator />
                  </Label>
                  <Tooltips
                    content="The title of the mapping set. Only required for the first publish."
                    side="right"
                  />
                </div>
                <Input
                  id="registry-title"
                  name="title"
                  value={values.title}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  aria-required="true"
                  aria-invalid={!!(touched.title && errors.title)}
                  aria-describedby={
                    touched.title && errors.title
                      ? "registry-title-error"
                      : undefined
                  }
                  placeholder="Enter mapping set title"
                />

                {/* Show validation errors after the field has been touched. */}
                {touched.title && errors.title && (
                  <p
                    id="registry-title-error"
                    className="text-xs text-destructive"
                  >
                    {errors.title}
                  </p>
                )}
              </div>

              {/* Optional mapping set description. */}
              <div className="space-y-2">
                <Label htmlFor="registry-description">Description</Label>

                <Textarea
                  id="registry-description"
                  name="description"
                  value={values.description}
                  onChange={handleChange}
                  rows={3}
                  placeholder="Describe your mapping set..."
                />
              </div>
            </section>
          )}

          {/* Link to the already published mapping set's versions. */}
          {/* Not for a set's own page, where uploads of new versions start. */}
          {!isFirstPublish && versions?.series_id && !uploadSeriesId && (
            <p className="border-b border-border pb-3 text-sm text-muted-foreground">
              This mapping set is already in the Registry.{" "}
              <Link
                href={mappingSetHref(versions.series_id)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
              >
                View mapping set
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </Link>
            </p>
          )}

          {/* Mapping set version, ORCID preferences, licence and status. */}
          <section className="-mt-2 space-y-4">
            {/*
              SemVer release type selector.
              The backend derives the version from the set's highest version.
            */}
            <RegistryVersionField
              versions={versions}
              loading={versionsLoading}
              releaseType={values.releaseType}
              validationError={
                touched.releaseType ? errors.releaseType : undefined
              }
              onChange={(value) => {
                setFieldValue("releaseType", value);
              }}
            />
            {/* An uploaded file's authors come from its own metadata. */}
            {!isUpload && (
              <RegistryOrcidFields
                includeAuthorOrcidIds={values.includeAuthorOrcidIds}
                onIncludeChange={(value) => {
                  setFieldValue("includeAuthorOrcidIds", value);
                }}
              />
            )}
            <RegistryLicenseField
              license={values.license}
              validationError={touched.license ? errors.license : undefined}
              onChange={(value) => {
                setFieldValue("license", value);
              }}
            />

            {/*
              Publish as soon as the import finishes, or keep a draft
              to review and publish later from the Registry.
            */}
            <RegistryStatusField
              status={values.status}
              onChange={(value) => {
                setFieldValue("status", value);
              }}
            />
          </section>

          {/* What publishing means, then the publisher accepts the terms. */}
          <section className="space-y-4">
            <PublishConsequences
              version={publishVersion(versions, values.releaseType)}
            />

            <div className="space-y-2">
              <div className="flex items-start gap-2">
                <Checkbox
                  id="registry-accept-terms"
                  name="acceptTerms"
                  checked={values.acceptTerms}
                  onCheckedChange={(checked) =>
                    setFieldValue("acceptTerms", checked === true)
                  }
                  aria-required="true"
                  aria-invalid={!!(touched.acceptTerms && errors.acceptTerms)}
                  aria-describedby={
                    touched.acceptTerms && errors.acceptTerms
                      ? "registry-accept-terms-error"
                      : undefined
                  }
                  className="mt-0.5"
                />
                <Label
                  htmlFor="registry-accept-terms"
                  className="block text-sm leading-snug font-normal"
                >
                  I confirm that I have the right to share these mappings under
                  the selected licence, including any content from licensed
                  vocabularies. I understand the implications of publishing and
                  agree to the{" "}
                  <a
                    href={REGISTRY_TERMS_PATH}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium underline"
                  >
                    Registry Terms
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  . <RequiredIndicator />
                </Label>
              </div>
              {touched.acceptTerms && errors.acceptTerms && (
                <p
                  id="registry-accept-terms-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {errors.acceptTerms}
                </p>
              )}
            </div>
          </section>

          {/* Cancel and publication actions. */}
          <DialogFooter className="gap-2 border-t border-border pt-5">
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={isSubmitting}
            >
              Cancel
            </Button>

            {/* Prevent duplicate submissions, and publishing before the versions are known. */}
            <Button type="submit" disabled={isSubmitting || !versions}>
              {values.status === "DRAFT" ? (
                <Save className="size-4" />
              ) : (
                <CloudUpload className="size-4" />
              )}
              {values.status === "DRAFT"
                ? isSubmitting
                  ? "Saving draft..."
                  : "Save as draft"
                : isSubmitting
                  ? isUpload
                    ? "Uploading..."
                    : "Publishing..."
                  : isUpload
                    ? "Upload and publish"
                    : "Publish"}
            </Button>
          </DialogFooter>
        </form>
      )}
    </Formik>
  );
}
