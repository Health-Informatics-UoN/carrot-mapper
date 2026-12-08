import { getMappingSetVersion } from "@/api/registry-read";
import { MappingSet, MappingSetSeries } from "@/types/mapping-registry";
import { getServerSession } from "next-auth";
import { options } from "@/auth/options";
import { enableRegistrySssomUploads } from "@/constants";

/**
 * Whether to offer the caller an upload of a new version of a set that was
 * uploaded from an SSSOM file (Carrot sets get new versions from their Scan
 * Report), when SSSOM uploads are enabled.
 *
 * The series API has no set-level permission, so this asks the newest
 * version, whose `can_manage` covers the set's owner, registry admins and
 * that version's publisher. Only the owner may add versions, so the others
 * see the button but the file check reports `set_uri_not_owned`.
 */
export async function canUploadVersion(
  series: MappingSetSeries,
  versions: MappingSet[],
): Promise<boolean> {
  if (enableRegistrySssomUploads !== "true") return false;
  if (series.source_scan_report || versions.length === 0) return false;
  const session = await getServerSession(options);
  if (!session?.token?.user) return false;
  const newest = await getMappingSetVersion(series.id, versions[0].id).catch(
    () => null,
  );
  return newest?.can_manage ?? false;
}
