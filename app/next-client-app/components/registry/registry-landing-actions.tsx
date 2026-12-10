import Link from "next/link";
import { Layers, Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enableRegistrySssomUploads } from "@/constants";
import { PublishToRegistryDialog } from "../scanreports/registry/PublishToRegistryDialog";

export function RegistryLandingActions({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="flex flex-wrap items-start justify-center gap-2 pt-5">
      <Link href="/registry/mappings">
        <Button size="lg" variant="secondary">
          <Route className="size-4" /> All mappings
        </Button>
      </Link>
      <Link href="/registry/mapping-sets">
        <Button size="lg" variant="secondary">
          <Layers className="size-4" /> All mapping sets
        </Button>
      </Link>
      {signedIn && enableRegistrySssomUploads === "true" && (
        <PublishToRegistryDialog type="sssom-upload" />
      )}
    </div>
  );
}
