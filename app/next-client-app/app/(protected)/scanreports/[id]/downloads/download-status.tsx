"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { getJobs } from "@/api/scanreports";
import { StatusIcon } from "@/components/core/StatusIcon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { GeneralStatus } from "@/constants/job";
import { usePollWhile } from "@/lib/hooks/usePollWhile";
import { cn } from "@/lib/utils";

/**
 * The latest mapping rules download job, while it is running or if it
 * failed. Follows a running job: polls just the download jobs until it
 * ends, then toasts the outcome and refreshes the page once, so the new
 * file appears in the list.
 *
 * Seeded from the server; key it on the job's id so a newer job replaces
 * this state.
 */
export function DownloadStatus({
  scanReportId,
  initialJob,
}: {
  scanReportId: string;
  initialJob: Job;
}) {
  const router = useRouter();
  const [job, setJob] = useState(initialJob);
  const running = job.status.value == "IN_PROGRESS";

  usePollWhile(running, async () => {
    const latest = (await getJobs(scanReportId, "download"))?.find(
      (candidate) => candidate.id === job.id,
    );
    if (!latest || latest.status.value == "IN_PROGRESS") return;

    setJob(latest);
    if (latest.status.value == "COMPLETE") {
      toast.success("Your mapping rules file is ready to download.");
    } else {
      toast.error("Generating the mapping rules file failed.", {
        description: latest.details || undefined,
      });
    }
    router.refresh();
  });

  if (job.status.value != "IN_PROGRESS" && job.status.value != "FAILED") {
    return null;
  }

  return (
    <Alert
      className={cn(
        "flex items-center border-2 p-2",
        running ? "border-orange-400 max-w-sm" : "border-red-400 max-w-[500px]"
      )}
    >
      <AlertDescription className="flex items-center">
        <StatusIcon
          status={job.status}
          statusOptions={GeneralStatus}
          disableTooltip={true}
        />
        <div className="ml-2 whitespace-pre-wrap text-pretty">
          {job.details}
        </div>
      </AlertDescription>
    </Alert>
  );
}
