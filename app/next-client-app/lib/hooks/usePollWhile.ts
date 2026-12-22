"use client";

import { useEffect, useEffectEvent } from "react";

import {
  JOB_STATUS_POLL_BACKOFF,
  JOB_STATUS_POLL_GIVE_UP_MS,
  JOB_STATUS_POLL_INITIAL_MS,
  JOB_STATUS_POLL_MAX_MS,
} from "@/constants/polling";

/**
 * Runs `check` again and again while `active` is true, so a status rendered
 * on the server can follow a background job until it finishes.
 *
 * `check` should fetch only the status it needs and apply what it finds
 * (set state, toast, etc.); when it does, `active` should become false,
 * which stops polling. The hook only decides when to check:
 *
 * - Waits get longer the longer the job runs (see `constants/polling.ts`).
 * - Only while the tab is visible; checks straight away when it is shown
 *   again.
 * - One check at a time: a slow check is never overlapped by the next.
 *   (Server actions from one client run one after another, so overlapping
 *   checks would also hold up the user's own actions.)
 * - Gives up after a while, for jobs that will never finish.
 * - A check that throws is logged and treated as "no news": polling
 *   carries on.
 *
 * `check` always sees the latest props and state; changing it doesn't
 * restart polling.
 */
export function usePollWhile(active: boolean, check: () => Promise<void>) {
  const runCheck = useEffectEvent(check);

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let checking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = JOB_STATUS_POLL_INITIAL_MS;
    const startedAt = Date.now();

    const gaveUp = () => Date.now() - startedAt >= JOB_STATUS_POLL_GIVE_UP_MS;

    const schedule = () => {
      clearTimeout(timer);
      if (cancelled || document.hidden || gaveUp()) return;
      timer = setTimeout(tick, delay);
      delay = Math.min(delay * JOB_STATUS_POLL_BACKOFF, JOB_STATUS_POLL_MAX_MS);
    };

    const tick = async () => {
      if (cancelled || checking || document.hidden || gaveUp()) return;
      checking = true;
      try {
        await runCheck();
      } catch (error) {
        // Logged so a bug in `check` isn't hidden; try again on the next tick.
        console.warn("Job status check failed", error);
      } finally {
        checking = false;
      }
      schedule();
    };

    // Hidden tabs stop scheduling; pick up again as soon as it's shown.
    const onVisibilityChange = () => {
      if (!document.hidden) void tick();
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [active]);
}
