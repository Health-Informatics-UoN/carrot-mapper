import Link from "next/link";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

// What still has to be set before a note / note_nlp table is in the exported
// rules. Its records are built from what its columns are used for rather than
// from mapping rules, so without this a table that isn't ready is just missing.
// Each problem links to where it's fixed, unless that's the page it's shown on.
export function NoteTableExportStatus({
  problems,
  scanReportId,
  tableId,
  shownOn,
  className,
}: {
  problems: NoteTableExportProblem[];
  scanReportId: number | string;
  tableId: number | string;
  shownOn?: "table" | "settings";
  className?: string;
}) {
  if (problems.length === 0) {
    return null;
  }
  const tablePage = `/scanreports/${scanReportId}/tables/${tableId}`;
  return (
    <Alert className={className}>
      <AlertCircleIcon />
      <AlertTitle>
        This table isn&apos;t fully in the exported rules yet
      </AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-5">
          {problems.map((problem) => (
            <li key={problem.message}>
              {problem.message}
              {problem.where === "table"
                ? shownOn !== "settings" && (
                    <>
                      {" "}
                      <Link
                        className="underline underline-offset-4"
                        href={`${tablePage}/update`}
                      >
                        Configure Table
                      </Link>
                    </>
                  )
                : shownOn !== "table" && (
                    <>
                      {" "}
                      <Link
                        className="underline underline-offset-4"
                        href={tablePage}
                      >
                        Open this table&apos;s columns
                      </Link>
                    </>
                  )}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
