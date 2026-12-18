"use client";

import { useState } from "react";
import { CloudUpload, Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRegistryPublishJob } from "@/lib/hooks/useRegistryPublishJob";
import type { PublishStatus, RegistryPublishJob } from "@/api/registry";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PublishToRegistryForm } from "./PublishToRegistryForm";
import { SssomBuilderWizard } from "./SssomBuilderWizard";
import { SssomUploadForm } from "./SssomUploadForm";
import { cn } from "@/lib/utils";

/* ---- Interface ---- */

// Publish a Scan Report's mappings, or upload an SSSOM file from elsewhere:
// as a new set, or (on an uploaded set's page, with its `setUri` and
// `latestVersion`) as a new version of it.
type Props =
  | {
      type: "carrot-direct-publish";
      scanReportId: string;
      scanReportName: string;
    }
  | { type: "sssom-upload"; setUri?: string; latestVersion?: string | null };

/**
 * Dialog for publishing a mapping set to the Registry.
 *
 * From a Scan Report, displays its details and publishes its mappings; from
 * the Registry, uploads an SSSOM file made outside Carrot as a new mapping
 * set, or as a new version of a set that was uploaded. An upload's metadata
 * comes from its file, so it has its own form.
 */

export function PublishToRegistryDialog(props: Props) {
  // Dialog open or closed State.

  const [open, setOpen] = useState(false);
  const [uploadTab, setUploadTab] = useState<"upload" | "wizard">("upload");
  const [generatedFile, setGeneratedFile] = useState<File | null>(null);

  // The publish in flight, if any; the button stays disabled until it finishes.
  const { job: publishingJob, track } = useRegistryPublishJob(
    props.type === "carrot-direct-publish"
      ? { type: props.type, scanReportId: props.scanReportId }
      : { type: props.type, setUri: props.setUri },
  );

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setUploadTab("upload");
      setGeneratedFile(null);
    }
  };

  const onPublished = (job: RegistryPublishJob, status: PublishStatus) => {
    track(job, status);
    handleOpenChange(false);
  };

  const isUpload = props.type === "sssom-upload";
  const isNewVersionUpload = props.type === "sssom-upload" && !!props.setUri;
  const title = isNewVersionUpload
    ? "Upload a New Version to Registry"
    : isUpload
      ? "Upload SSSOM Mappings to Registry"
      : "Publish Mappings to Registry";
  const triggerLabel = isNewVersionUpload
    ? "Upload New Version"
    : isUpload
      ? "Upload SSSOM Mappings"
      : "Publish Mappings to Registry";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn(
            "text-foreground",
            !!publishingJob &&
              "cursor-not-allowed text-orange-600 border-orange-600",
          )}
          disabled={!!publishingJob}
          aria-busy={!!publishingJob}
        >
          {publishingJob ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              {isUpload ? "Importing" : "Publishing"} v
              {publishingJob.set_version} to Registry...
            </>
          ) : (
            <>
              <CloudUpload className="size-4" />
              {triggerLabel}
            </>
          )}
        </Button>
      </DialogTrigger>

      {/* Responsive dialog with a right-to-centre opening animation. */}
      <DialogContent
        className={cn(
          "max-h-[calc(100svh-2rem)] max-w-[calc(100%-2rem)] overflow-y-auto",
          isUpload && uploadTab === "wizard" ? "sm:max-w-4xl" : "sm:max-w-3xl",
          "data-[state=open]:slide-in-from-right-full",
          "data-[state=closed]:slide-out-to-right-full",
        )}
      >
        {/* Display the dialog title and selected Scan Report details. */}
        <DialogHeader className="border-b border-border pb-5 text-left">
          <DialogTitle>{title}</DialogTitle>

          <DialogDescription className="break-words pt-2 text-sm">
            {isNewVersionUpload ? (
              <>
                Upload an SSSOM file (or build one from a TSV/CSV) as a new
                version of this mapping set. Its mapping_set_id must be this
                set&apos;s, and its version higher than the latest.{" "}
                <span className="font-bold">
                  Its earlier versions stay in the Registry.
                </span>
              </>
            ) : props.type === "sssom-upload" ? (
              <>
                Upload an existing SSSOM file, or use the browser-side wizard to
                convert a TSV/CSV mapping table into SSSOM before uploading.{" "}
                <span className="font-bold">
                  It is published as a new mapping set.
                </span>
              </>
            ) : (
              <>
                <span className="mb-1 flex flex-wrap items-baseline gap-x-3">
                  <span>
                    Scan Report Name:{" "}
                    <strong className="font-semibold text-foreground">
                      {props.scanReportName}
                    </strong>
                  </span>
                  <span>
                    <span aria-hidden="true" className="mr-3 hidden sm:inline">
                      |
                    </span>
                    ID:{" "}
                    <strong className="font-semibold text-foreground">
                      {props.scanReportId}
                    </strong>
                  </span>
                </span>
                Publish mapping rules in Mapper to the Carrot Mapping Registry
                as SSSOM mappings.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Remounting on open resets unsaved form state for each session. */}
        {open &&
          (props.type === "sssom-upload" ? (
            <Tabs
              value={uploadTab}
              onValueChange={(value) =>
                setUploadTab(value as "upload" | "wizard")
              }
              className="space-y-4"
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="upload" className="gap-1.5">
                  <CloudUpload className="size-4" />
                  Upload SSSOM file
                </TabsTrigger>
                <TabsTrigger value="wizard" className="gap-1.5">
                  <Wand2 className="size-4" />
                  Build SSSOM from TSV/CSV
                </TabsTrigger>
              </TabsList>

              <TabsContent value="upload" className="mt-0">
                <SssomUploadForm
                  key={
                    generatedFile
                      ? `${generatedFile.name}-${generatedFile.lastModified}`
                      : "manual-upload"
                  }
                  setUri={props.setUri}
                  latestVersion={props.latestVersion}
                  initialFile={generatedFile}
                  onCancel={() => handleOpenChange(false)}
                  onPublished={onPublished}
                />
              </TabsContent>

              <TabsContent value="wizard" className="mt-0">
                <SssomBuilderWizard
                  setUri={props.setUri}
                  latestVersion={props.latestVersion}
                  onCancel={() => handleOpenChange(false)}
                  onUseGeneratedFile={(file) => {
                    setGeneratedFile(file);
                    setUploadTab("upload");
                  }}
                />
              </TabsContent>
            </Tabs>
          ) : (
            <PublishToRegistryForm
              scanReportId={props.scanReportId}
              onCancel={() => handleOpenChange(false)}
              onPublished={onPublished}
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}
