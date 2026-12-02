import { ReactNode } from "react";
import { Detail } from "./detail";

export function Section({
  title,
  children,
  icon,
}: {
  title: string;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        {icon}
        {title}
      </h2>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</dl>
    </div>
  );
}

/** Details that are only worth a row when they have a value. */
export function optional(details: [label: string, value: string][]) {
  return details
    .filter(([, value]) => value)
    .map(([label, value]) => (
      <Detail key={label} label={label} value={value} />
    ));
}

export const slotValue = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value);
