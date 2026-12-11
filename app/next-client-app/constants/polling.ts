// How often the UI re-checks a background job (an upload, an auto-mapping
// run, a rules download) while it is running. Checks start quick, so a short
// job turns green promptly, then slow down for long ones to keep load low:
// 5s, 6s, 7.2s, ... reaching one a minute after about five minutes.

/** Wait before the first check. */
export const JOB_STATUS_POLL_INITIAL_MS = 5_000;
/** Longest wait between checks. */
export const JOB_STATUS_POLL_MAX_MS = 60_000;
/** Each wait is this many times longer than the last. */
export const JOB_STATUS_POLL_BACKOFF = 1.2;
/**
 * Stop checking after this long, e.g. for a job whose worker died and that
 * will never finish. Reloading the page starts checking again.
 */
export const JOB_STATUS_POLL_GIVE_UP_MS = 60 * 60_000;
