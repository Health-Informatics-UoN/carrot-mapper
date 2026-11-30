import Link from "next/link";
import { CloudUpload, Layers, Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { View } from "@/types/mapping-registry";

type RegistryLandingActionsProps = {
  onBrowse: (view: View) => void;
};

export function RegistryLandingActions({
  onBrowse,
}: RegistryLandingActionsProps) {
  return (
    <div className="flex flex-wrap items-start justify-center gap-2 pt-5">
      <Button
        size="lg"
        variant="outline"
        onClick={() => onBrowse("mappings")}
      >
        <Route className="size-4" /> All mappings
      </Button>
      <Button
        size="lg"
        variant="outline"
        onClick={() => onBrowse("sets")}
      >
        <Layers className="size-4" /> All mapping sets
      </Button>
      <Button
        size="lg"
        asChild
      >
        <Link href="/scanreports/">
          <CloudUpload className="size-4" /> Publish
        </Link>
      </Button>
    </div>
  );
}
