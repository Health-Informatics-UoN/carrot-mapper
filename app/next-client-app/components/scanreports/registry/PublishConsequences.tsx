import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Globe, Lock, Repeat, ShieldAlert } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

interface Props {
  /** The version this publish creates, once it's known. */
  version: string | null;
}

interface Consequence {
  id: string;
  icon: LucideIcon;
  title: string;
  body: ReactNode;
}

/**
 * What publishing to the Registry means, shown before the publisher accepts
 * the Registry Terms.
 */
export function PublishConsequences({ version }: Props) {
  const versionName = version ? `Version ${version}` : "This version";

  const consequences: Consequence[] = [
    {
      id: "public",
      icon: Globe,
      title: "Public and permanent",
      body: (
        <>
          {versionName} becomes visible to anyone, without login, on the Carrot
          Mapping Registry. Anyone can search it and download it in SSSOM
          format.
        </>
      ),
    },
    {
      id: "immutable",
      icon: Lock,
      title: "Immutable",
      body: (
        <>
          A published version and its licence can&apos;t be edited. To change
          something, publish a new version. If you withdraw a version, the
          Registry stops sharing its mappings, but copies that have already been
          downloaded stay under this licence.
        </>
      ),
    },
    {
      id: "reuse",
      icon: Repeat,
      title: "Reuse",
      body: (
        <>
          The licences on offer dedicate your mappings to the public domain:
          anyone may reuse and adapt them for any purpose, without conditions
          and without having to credit you.
        </>
      ),
    },
    {
      id: "warranty",
      icon: ShieldAlert,
      title: "No warranty",
      body: (
        <>
          The Registry hosts the mappings as provided. It does not validate them
          and accepts no liability for their accuracy or how they are used.
        </>
      ),
    },
  ];

  return (
    <div className="rounded-lg border">
      <div className="border-b px-4 py-3">
        <h4 className="text-sm font-medium">What publishing means</h4>
        <p className="text-muted-foreground text-xs">
          Please review before accepting the Registry Terms.
        </p>
      </div>
      <Accordion type="multiple" className="px-4">
        {consequences.map(({ id, icon: Icon, title, body }) => (
          <AccordionItem key={id} value={id}>
            <AccordionTrigger className="items-center py-3 hover:no-underline">
              <span className="flex items-center gap-2.5">
                <span className="bg-muted flex size-7 shrink-0 items-center justify-center rounded-md">
                  <Icon className="text-muted-foreground size-4" />
                </span>
                {title}
              </span>
            </AccordionTrigger>
            <AccordionContent className="text-muted-foreground pl-[2.375rem] pb-3">
              {body}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}
