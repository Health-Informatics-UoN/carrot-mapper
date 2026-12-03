import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { REGISTRY_TERMS_VERSION } from "@/constants/mapping-registry";
import { registryContactEmail } from "@/constants";
import { LICENSE_SUMMARIES } from "@/constants/mapping-registry";

export const metadata: Metadata = {
  title: "Registry Terms | Carrot Mapping Registry",
  description:
    "Interim terms for publishing and reusing mappings in the Carrot Mapping Registry.",
};

const OPEN_LICENSES = Object.keys(LICENSE_SUMMARIES);

function Section({
  id,
  number,
  title,
  children,
}: {
  id: string;
  number: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20 space-y-3">
      <h2 className="text-lg font-semibold">
        {number}. {title}
      </h2>
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        {children}
      </div>
    </section>
  );
}

export default function RegistryTermsPage() {
  return (
    <article className="mx-auto w-full max-w-3xl space-y-8 py-8">
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link href="/registry">
          <ArrowLeft className="size-4" /> Back to Registry
        </Link>
      </Button>

      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Carrot Mapping Registry Terms
        </h1>
        <p className="text-sm text-muted-foreground">
          These terms apply when you publish mappings to, or reuse mappings
          from, the Carrot Mapping Registry (&ldquo;the Registry&rdquo;),
          operated by the University of Nottingham (&ldquo;UoN&rdquo;).
        </p>
      </header>

      <Alert>
        <Info />
        <AlertTitle>Interim terms</AlertTitle>
        <AlertDescription>
          These terms are pending review by the University of Nottingham legal
          team and may change. Version {REGISTRY_TERMS_VERSION}.
        </AlertDescription>
      </Alert>

      <Section id="your-content" number={1} title="Your content">
        <p>
          You keep ownership of the mappings you publish. Nothing in these terms
          transfers ownership of your content to UoN.
        </p>
      </Section>

      <Section
        id="licence-to-the-registry"
        number={2}
        title="Licence to the Registry"
      >
        <p>
          By publishing, you grant UoN a worldwide, royalty-free licence to
          host, store, reproduce, display, index, convert between SSSOM formats
          and distribute your content, as needed to run the Registry.
        </p>
      </Section>

      <Section
        id="licence-to-other-users"
        number={3}
        title="Licence to other users"
      >
        <p>
          Every published version is public and is available to anyone under the
          open licence you selected when publishing. The Registry currently
          accepts only these public-domain dedications:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          {OPEN_LICENSES.map((license) => (
            <li key={license}>{license}</li>
          ))}
        </ul>
        <p>Private or restricted mapping sets are not supported.</p>
      </Section>

      <Section
        id="publisher-responsibilities"
        number={4}
        title="Your responsibilities as a publisher"
      >
        <p>By publishing, you confirm that:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            you have the right to share the content under the licence you
            selected, including any terms from restricted or licensed
            vocabularies (for example CPT4 or licensed SNOMED CT content);
          </li>
          <li>
            the content contains no personal data or data that could identify an
            individual.
          </li>
        </ul>
      </Section>

      <Section
        id="reuser-responsibilities"
        number={5}
        title="Responsibilities of reusers"
      >
        <p>
          Mappings in the Registry are currently dedicated to the public
          domain, so they can be reused for any purpose without conditions.
          Crediting the publisher is appreciated but not required. If the
          Registry later accepts licences with conditions, reusers must follow
          the licence a version was published under; the Registry does not
          enforce licences.
        </p>
      </Section>

      <Section
        id="permanence-and-withdrawal"
        number={6}
        title="Permanence and withdrawal"
      >
        <p>
          Published versions are immutable: a version and its licence cannot be
          edited or made private. To change something, publish a new version.
        </p>
        <p>
          A version may be withdrawn from listings, but copies that have already
          been downloaded remain available to their holders under the licence
          they were published with.
        </p>
      </Section>

      <Section id="takedown" number={7} title="Takedown and contact">
        <p>
          If you believe content in the Registry infringes your rights, or
          contains personal or restricted data, please tell us and we will
          review it and may withdraw it.
        </p>
        {/* TODO: replace with the confirmed takedown contact. */}
        <p>
          Contact:{" "}
          <a href={`mailto:${registryContactEmail}`} className="underline">
            <span className="font-medium text-foreground">
              {registryContactEmail ?? "thien.nguyen1@nottingham.ac.uk"}
            </span>
          </a>
          .
        </p>
      </Section>

      <Section
        id="disclaimer"
        number={8}
        title="Disclaimer and limitation of liability"
      >
        <p>
          The Registry and all content in it are provided &ldquo;as is&rdquo;,
          without warranty of any kind. Mappings are not clinically validated
          and the Registry does not check their accuracy. To the extent
          permitted by law, UoN accepts no liability for how the Registry or its
          content is used.
        </p>
      </Section>

      <Section id="changes" number={9} title="Changes to these terms">
        <p>
          We may update these terms, for example once the legal review is
          complete. The version above changes when they do. Each publish records
          the version of the terms the publisher accepted.
        </p>
      </Section>
    </article>
  );
}
