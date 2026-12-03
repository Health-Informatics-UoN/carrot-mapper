import { Globe } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

interface Props {
  /** The version this publish creates, once it's known. */
  version: string | null;
}

/**
 * What publishing to the Registry means, shown before the publisher accepts
 * the Registry Terms.
 */
export function PublishConsequences({ version }: Props) {
  const versionName = version ? `Version ${version}` : "This version";

  return (
    <Alert>
      <Globe />
      <AlertTitle>What publishing means</AlertTitle>
      <AlertDescription>
        <ul className="mt-1 list-disc space-y-1.5 pl-4">
          <li>
            <strong className="text-foreground">Public and permanent:</strong>{" "}
            {versionName} becomes visible to anyone, without login, on the
            Carrot Mapping Registry. Anyone can search it and download it in
            SSSOM format.
          </li>
          <li>
            <strong className="text-foreground">Immutable:</strong> A published
            version and its licence can&apos;t be edited or made private. To
            change something, publish a new version. Copies that have already
            been downloaded stay under this licence.
          </li>
          <li>
            <strong className="text-foreground">Reuse:</strong> Others may reuse
            and adapt your mappings under the licence you choose. The licence
            sets their obligations (e.g. attribution). The Registry does not
            enforce licences.
          </li>
          <li>
            <strong className="text-foreground">No warranty:</strong> The
            Registry hosts the mappings as provided. It does not validate them
            and accepts no liability for their accuracy or how they are used.
          </li>
        </ul>
      </AlertDescription>
    </Alert>
  );
}
