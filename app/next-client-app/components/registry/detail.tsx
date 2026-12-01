import type { ReactNode } from "react";

type DetailProps = {
  label: string;
  value: ReactNode;
  /** Shown under the value in monospace, e.g. the CURIE behind a label. */
  hint?: string;
};

// A label/value pair for use inside a <dl>.
export function Detail({ label, value, hint }: DetailProps) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm text-foreground">
        {value}
        {hint && hint !== value && (
          <span className="block break-all font-mono text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </dd>
    </div>
  );
}
