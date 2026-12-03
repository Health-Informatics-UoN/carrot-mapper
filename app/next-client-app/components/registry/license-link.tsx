import { ExternalLink } from "lucide-react";
import { orDash } from "@/lib/registry/format";
import { licenseHref } from "@/lib/registry/urls";

/** A mapping set's licence id, linked to its SPDX page. */
export function LicenseLink({ license }: { license: string | null }) {
  if (!license) return orDash(license);
  return (
    <a
      href={licenseHref(license)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
    >
      {license}
      <ExternalLink aria-hidden="true" className="size-3" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
