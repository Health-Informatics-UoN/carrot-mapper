import Link from "next/link";
import { Layers, Route } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RegistryLandingActions() {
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
      {/* TODO: Until we have the backend for this, hide the publish button. 
      Also, we only render this if the user is logged in */}
      {/* <Link href="#">
        <Button size="lg" variant="outline">
          <CloudUpload className="size-4" /> Publish Mappings
        </Button>
      </Link> */}
    </div>
  );
}
