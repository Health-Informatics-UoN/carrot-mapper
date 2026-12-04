import { getMappingSetVersion } from "@/api/registry-read";
import { MappingSet, MappingSetSeries } from "@/types/mapping-registry";
import { getServerSession } from "next-auth";
import { options } from "@/auth/options";

/**
 * Whether the caller may upload a new version of a set that was uploaded
 * from an SSSOM file (Carrot sets get new versions from their Scan Report).
 * The list API has no permissions, so this asks the newest version, whose
 * `can_manage` covers the set's owner and registry admins. The upload
 * endpoint checks again.
 */
export async function canUploadVersion(
  series: MappingSetSeries,
  versions: MappingSet[],
): Promise<boolean> {
  if (series.source_scan_report || versions.length === 0) return false;
  const session = await getServerSession(options);
  if (!session?.token?.user) return false;
  const newest = await getMappingSetVersion(series.id, versions[0].id).catch(
    () => null,
  );
  return newest?.can_manage ?? false;
}
