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

interface Props {
  scanReportId?: string;
  scanReportName?: string;
  type: "carrot-direct-publish" | "sssom-upload";
}

/**
 * Dialog for publishing a Scan Report's mapping set to the Registry.
 *
 * Displays the Scan Report details and renders the publishing form,
 * allowing users to configure the mapping set metadata.
 */

export function PublishToRegistryDialog({
  scanReportId = "",
  scanReportName = "",
  type,
}: Props) {
  // Dialog open or closed State.

  const [open, setOpen] = useState(false);

  // The publish in flight, if any; the button stays disabled until it finishes.
  const { job: publishingJob, track } = useRegistryPublishJob(scanReportId);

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
              Publishing v{publishingJob.set_version} to Registry...
            </>
          ) : (
            <>
              <CloudUpload className="size-4" />
              Publish Mappings to Registry
            </>
          )}
        </Button>
      </DialogTrigger>

      {/* Responsive dialog with a right-to-centre opening animation. */}
      <DialogContent
        className="
          max-h-[calc(100svh-2rem)] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-2xl
          data-[state=open]:slide-in-from-right-full
          data-[state=closed]:slide-out-to-right-full
        "
      >
        {/* Display the dialog title and selected Scan Report details. */}
        <DialogHeader className="border-b border-border pb-5 text-left">
          <DialogTitle>Publish Mappings to Registry</DialogTitle>

          <DialogDescription className="wrap=break-words pt-2 text-sm">
            <span className="mb-1 flex flex-wrap items-baseline gap-x-3">
              <span>
                Scan Report Name:{" "}
                <strong className="font-semibold text-foreground">
                  {scanReportName}
                </strong>
              </span>
              <span>
                <span aria-hidden="true" className="mr-3 hidden sm:inline">
                  |
                </span>
                ID:{" "}
                <strong className="font-semibold text-foreground">
                  {scanReportId}
                </strong>
              </span>
            </span>
            Publish a mapping set to the Carrot Mapping Registry.
          </DialogDescription>
        </DialogHeader>

        {/* Remounting on open resets unsaved form state for each session. */}
        {open && (
          <PublishToRegistryForm
            scanReportId={scanReportId}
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
