"use client";

import { useSyncExternalStore } from "react";
import { format, isValid, parseISO } from "date-fns";

// A fixed local time used only to size the placeholder. Formatting it gives
// the same text in every time zone (no DST change falls on this date), so
// the server and browser placeholders always match.
const PLACEHOLDER_DATE = new Date(2000, 11, 28, 22, 22);

const noSubscription = () => () => {};

/**
 * Whether this render runs in the browser after hydration. False on the
 * server and while hydrating, so the first browser render matches the
 * server's HTML; true for client-side navigations and re-renders.
 */
const useIsHydrated = () =>
  useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

interface LocalDateTimeProps {
  /** An ISO 8601 timestamp, as the API returns it. */
  value: string | Date | null | undefined;
  /** A date-fns format pattern. Defaults to e.g. "3 Dec 2026 16:27". */
  pattern?: string;
  /** Shown when there is no value. */
  fallback?: string;
  className?: string;
}

/**
 * A date and time in the viewer's own time zone, with the full date, time and
 * time zone on hover.
 *
 * The server doesn't know the viewer's time zone, so formatting there shows
 * server time (and a server-rendered client component then fails hydration
 * when the two zones differ). Instead the server renders a hidden
 * placeholder of the same shape, and the browser shows the local time once
 * it takes over. Client-side navigations show it straight away.
 */
export function LocalDateTime({
  value,
  pattern = "d MMM yyyy HH:mm",
  fallback = "",
  className,
}: LocalDateTimeProps) {
  const hydrated = useIsHydrated();

  if (!value) return <>{fallback}</>;
  const date = typeof value === "string" ? parseISO(value) : value;
  if (!isValid(date)) return <>{String(value)}</>;
  const iso = date.toISOString();

  if (!hydrated) {
    return (
      <time
        dateTime={iso}
        aria-hidden="true"
        className={className ? `invisible ${className}` : "invisible"}
      >
        {format(PLACEHOLDER_DATE, pattern)}
      </time>
    );
  }

  return (
    <time
      dateTime={iso}
      className={className}
      title={new Intl.DateTimeFormat(undefined, {
        dateStyle: "full",
        timeStyle: "long",
      }).format(date)}
    >
      {format(date, pattern)}
    </time>
  );
}
