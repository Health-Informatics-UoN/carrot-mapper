import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import { Mapping, MappingSet } from "@/types/mapping-registry";
import { History } from "lucide-react";
import Link from "next/link";

/** A cell's main value with supporting details underneath. */
export function NewerVersionAlert({
  mapping,
  newerVersion,
}: {
  mapping: Mapping;
  newerVersion: MappingSet;
}) {
  return (
    <Alert>
      <History className="size-4" />
      <AlertTitle>From an older version of this mapping set</AlertTitle>
      <AlertDescription>
        <p>
          This mapping was published in v{mapping.mapping_set.set_version}.{" "}
          {newerVersion.title} is now at{" "}
          <Link
            className="font-medium underline underline-offset-4"
            href={mappingSetVersionHref(newerVersion.series, newerVersion.id)}
          >
            v{newerVersion.set_version}
          </Link>
          .
        </p>
      </AlertDescription>
    </Alert>
  );
}
