import { getServerSession } from "next-auth";
import { options } from "@/auth/options";
import { RegistryListPageWithSuspense } from "@/components/registry/registry-list-page";

export default async function RegistryMappingSetsPage() {
  // Reading is public; signed-in users can also list their own sets.
  const session = await getServerSession(options);
  return (
    <RegistryListPageWithSuspense
      view="sets"
      signedIn={!!session?.token?.user}
    />
  );
}
