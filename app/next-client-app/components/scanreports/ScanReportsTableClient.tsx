"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import { toast } from "sonner";

import { getJobs } from "@/api/scanreports";
import { DataTable } from "@/components/data-table";
import { columns } from "@/app/(protected)/scanreports/[id]/columns";
import {
  latestTableRun,
  tableRunState,
  tablesToFollow,
} from "@/lib/job-status";
import { usePollWhile } from "@/lib/hooks/usePollWhile";

/**
 * A Scan Report's tables, following any auto-mapping runs in progress:
 * polls just the report's jobs while a run is going, keeping each table's
 * "Jobs Progress" (and whether it can be configured) current, and toasts
 * each run's outcome as it ends.
 */
export default function ScanReportsTableClient({
  initialScanReportsResult,
  scanReportId,
  Filter,
  count,
}: {
  initialScanReportsResult: ScanReportTable[];
  scanReportId: string;
  Filter: JSX.Element;
  count: number;
}) {
  // Every table carries the whole report's jobs; keep one copy.
  const initialJobs = initialScanReportsResult[0]?.jobs ?? [];
  const tableIds = initialScanReportsResult.map((table) => table.id);

  const [jobs, setJobs] = useState(initialJobs);
  // Tables whose run is being followed until it ends.
  const [following, setFollowing] = useState(() =>
    tablesToFollow(initialJobs, tableIds),
  );

  // A fresh server render (new filter, after configuring a table, etc.)
  // replaces what we have.
  const [prevResult, setPrevResult] = useState(initialScanReportsResult);
  if (initialScanReportsResult !== prevResult) {
    setPrevResult(initialScanReportsResult);
    setJobs(initialJobs);
    setFollowing(tablesToFollow(initialJobs, tableIds));
  }

  // The server render the page is showing now, so a check can tell if a
  // newer one arrived while it waited for the jobs.
  const currentResult = useRef(initialScanReportsResult);
  useEffect(() => {
    currentResult.current = initialScanReportsResult;
  }, [initialScanReportsResult]);

  const tables = useMemo(
    () => initialScanReportsResult.map((table) => ({ ...table, jobs })),
    [initialScanReportsResult, jobs],
  );

  usePollWhile(following.length > 0, async () => {
    const startedWith = initialScanReportsResult;
    const latest = await getJobs(scanReportId);
    // null: couldn't load them this time; keep waiting.
    if (!latest) return;
    // A newer server render replaced the state this check started from;
    // its result could undo that, so drop it. The next check starts afresh.
    if (currentResult.current !== startedWith) return;

    const stillRunning: number[] = [];
    for (const tableId of following) {
      const state = tableRunState(latestTableRun(latest, tableId));
      if (state === "running") {
        stillRunning.push(tableId);
        continue;
      }
      const name =
        initialScanReportsResult.find((table) => table.id === tableId)
          ?.name ?? "table";
      if (state === "complete") {
        toast.success(`Auto-mapping of table "${name}" is complete.`);
      } else if (state === "failed") {
        toast.error(`Auto-mapping of table "${name}" failed.`, {
          description: "Click its Jobs Progress icon for details.",
        });
      }
    }

    // Jobs always update, so progress shown in the jobs dialog stays live.
    setJobs(latest);
    // Filter what's followed now rather than replace it, so a table that
    // started being followed meanwhile isn't dropped.
    setFollowing((current) =>
      current.filter(
        (tableId) =>
          stillRunning.includes(tableId) || !following.includes(tableId),
      ),
    );
  });

  return (
    <div>
      <DataTable
        columns={columns}
        data={tables}
        count={count}
        Filter={Filter}
      />
    </div>
  );
}
