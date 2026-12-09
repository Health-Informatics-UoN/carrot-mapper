import { getServerSession } from "next-auth";
import { options } from "@/auth/options";
import { RegistryLandingPage } from "@/components/registry/registry-landing-page";

export default async function RegistryPage() {
  const session = await getServerSession(options);
  return <RegistryLandingPage signedIn={!!session?.token?.user} />;
}
