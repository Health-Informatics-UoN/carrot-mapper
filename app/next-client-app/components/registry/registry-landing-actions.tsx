import Link from "next/link";
import { CloudUpload, Layers, Route } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RegistryLandingActions({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="flex flex-wrap items-start justify-center gap-2 pt-5">
      <Link href="/registry/mappings">
        <Button size="lg" variant="outline">
          <Route className="size-4" /> All mappings
        </Button>
      </Link>
      <Link href="/registry/mapping-sets">
        <Button size="lg" variant="outline">
          <Layers className="size-4" /> All mapping sets
        </Button>
      </Link>
      {signedIn && (
        <Link href="/scanreports">
          <Button size="lg" variant="secondary">
            <CloudUpload className="size-4" /> Publish Mappings
          </Button>
        </Link>
      )}
    </div>
  );
}
