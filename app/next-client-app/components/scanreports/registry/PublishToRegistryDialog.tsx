"use client";

import { useState } from "react";
import { CloudUpload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRegistryPublishJob } from "@/lib/hooks/useRegistryPublishJob";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { PublishToRegistryForm } from "./PublishToRegistryForm";
import { cn } from "@/lib/utils";

/* ---- Interface ---- */

// Publish a Scan Report's mappings, or upload an SSSOM file from elsewhere:
// as a new set, or (with `seriesId`) as a new version of an uploaded set.
type Props =
  | {
      type: "carrot-direct-publish";
      scanReportId: string;
      scanReportName: string;
    }
  | { type: "sssom-upload"; seriesId?: string };

/**
 * Dialog for publishing a mapping set to the Registry.
 *
 * From a Scan Report, displays its details and publishes its mappings; from
 * the Registry, uploads an SSSOM file made outside Carrot as a new mapping
 * set, or as a new version of a set that was uploaded. Both render the publishing form for the mapping set metadata.
 */

export function PublishToRegistryDialog(props: Props) {
  // Dialog open or closed State.

  const [open, setOpen] = useState(false);

  // The publish in flight, if any; the button stays disabled until it finishes.
  const { job: publishingJob, track } = useRegistryPublishJob(props);

  const isUpload = props.type === "sssom-upload";
  const isNewVersionUpload = props.type === "sssom-upload" && !!props.seriesId;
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
    <Dialog open={open} onOpenChange={setOpen}>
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
        className="
          max-h-[calc(100svh-2rem)] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-3xl
          data-[state=open]:slide-in-from-right-full
          data-[state=closed]:slide-out-to-right-full
        "
      >
        {/* Display the dialog title and selected Scan Report details. */}
        <DialogHeader className="border-b border-border pb-5 text-left">
          <DialogTitle>{title}</DialogTitle>

          <DialogDescription className="break-words pt-2 text-sm">
            {isNewVersionUpload ? (
              <>
                Upload an SSSOM file as a new version of this mapping set.{" "}
                <span className="font-bold">
                  Its earlier versions stay in the Registry.
                </span>
              </>
            ) : props.type === "sssom-upload" ? (
              <>
                Upload an SSSOM file made outside Carrot to the Carrot Mapping
                Registry.{" "}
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
        {open && (
          <PublishToRegistryForm
            target={props}
            onCancel={() => setOpen(false)}
            onPublished={(job, status) => {
              track(job, status);
              setOpen(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
