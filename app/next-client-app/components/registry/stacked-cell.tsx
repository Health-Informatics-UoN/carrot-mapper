import type { ReactNode } from "react";

/** A cell's main value with supporting details underneath. */
export function StackedCell({
  children,
  details,
}: {
  children: ReactNode;
  details: (string | null | undefined)[];
}) {
  const shown = details.filter(Boolean);
  return (
    <div className="max-w-64 whitespace-normal text-left">
      {children}
      {shown.length > 0 && (
        <span className="block break-all font-mono text-xs text-muted-foreground">
          {shown.join(" · ")}
        </span>
      )}
    </div>
  );
}
