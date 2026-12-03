import Link from "next/link";
import { Ban, FilePen, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatDateTime } from "@/lib/registry/format";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import type {
  MappingSetBrief,
  MappingSetDetail,
} from "@/types/mapping-registry";

/** Whether the version's import is still loading it into the registry. */
export const isImporting = (mappingSet: MappingSetDetail) =>
  mappingSet.import_job?.status === "PENDING" ||
  mappingSet.import_job?.status === "RUNNING";

/**
 * Explains a version that isn't published: why it was withdrawn and what is
 * still available, or that a draft is only visible to the people who can
 * manage it.
 */
export function MappingSetStatusNotice({
  mappingSet,
  latestVersion,
}: {
  mappingSet: MappingSetDetail;
  /** The set's latest published version, when it isn't this one. */
  latestVersion?: MappingSetBrief;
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
          {mappingSet.can_manage ? (
            <p>
              It is no longer listed or searchable. Only its publisher, the
              mapping set&apos;s owner and registry admins can see its mappings
              or download it.
            </p>
          ) : (
            <p>Its mappings and SSSOM file are no longer available.</p>
          )}
          {latestVersion && (
            <p>
              The latest version of {latestVersion.title} is{" "}
              <Link
                className="font-medium underline underline-offset-4"
                href={mappingSetVersionHref(
                  latestVersion.series,
                  latestVersion.id,
                )}
              >
                v{latestVersion.set_version}
              </Link>
              .
            </p>
          )}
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
