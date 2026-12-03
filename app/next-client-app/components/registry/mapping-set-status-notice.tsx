import { Ban, FilePen, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatDateTime } from "@/lib/registry/format";
import type { MappingSetDetail } from "@/types/mapping-registry";

/** Whether the version's import is still loading it into the registry. */
export const isImporting = (mappingSet: MappingSetDetail) =>
  mappingSet.import_job?.status === "PENDING" ||
  mappingSet.import_job?.status === "RUNNING";

/**
 * Explains a version that isn't published: why it was withdrawn, or that a
 * draft is only visible to the people who can manage it.
 */
export function MappingSetStatusNotice({
  mappingSet,
}: {
  mappingSet: MappingSetDetail;
}) {
  if (mappingSet.status === "WITHDRAWN") {
    return (
      <Alert variant="destructive">
        <Ban className="size-4" />
        <AlertTitle>
          This version was withdrawn
          {mappingSet.withdrawn_at
            ? ` on ${formatDateTime(mappingSet.withdrawn_at)}`
            : ""}
        </AlertTitle>
        <AlertDescription>
          {mappingSet.withdrawal_reason && (
            <p className="whitespace-pre-wrap break-words">
              Reason: {mappingSet.withdrawal_reason}
            </p>
          )}
          <p>
            It is no longer listed or searchable, but stays available here and
            for download.
          </p>
        </AlertDescription>
      </Alert>
    );
  }

  if (mappingSet.status === "DRAFT") {
    const importing = isImporting(mappingSet);
    return (
      <Alert>
        {importing ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <FilePen className="size-4" />
        )}
        <AlertTitle>
          {importing
            ? "This draft is still importing"
            : "This version is a draft"}
        </AlertTitle>
        <AlertDescription>
          <p>
            Only its publisher, the mapping set&apos;s owner and registry admins
            can see it. It won&apos;t be listed or searchable until it is
            published.
          </p>
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}
