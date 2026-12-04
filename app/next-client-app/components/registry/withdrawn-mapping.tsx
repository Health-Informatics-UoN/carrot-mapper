import Link from "next/link";
import { ArrowLeft, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mappingSetVersionHref } from "@/lib/registry/urls";
import type { MappingSetDetail } from "@/types/mapping-registry";

/**
 * Shown instead of a mapping that belongs to a withdrawn version the viewer
 * can't manage: the mapping itself is no longer available, but its version's
 * page (a tombstone) still explains why.
 */
export function WithdrawnMapping({
  mappingSet,
}: {
  /** The withdrawn version, when its details could be loaded. */
  mappingSet: MappingSetDetail | null;
}) {
  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-xl flex-col items-center justify-center text-center">
      <Ban className="mb-3 size-9 text-muted-foreground" />
      <h1 className="text-2xl font-semibold">Mapping no longer available</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {mappingSet
          ? `This mapping is part of ${mappingSet.title} v${mappingSet.set_version}, which has been withdrawn.`
          : "This mapping is part of a mapping set version that has been withdrawn."}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {mappingSet && (
          <Button asChild>
            <Link
              href={mappingSetVersionHref(mappingSet.series, mappingSet.id)}
            >
              Why it was withdrawn
            </Link>
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href="/registry">
            <ArrowLeft className="size-4" /> Back to Registry
          </Link>
        </Button>
      </div>
    </div>
  );
}
