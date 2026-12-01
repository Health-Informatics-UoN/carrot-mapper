import { Forum } from "next/font/google";
import Link from "next/link";

const forum = Forum({
  subsets: ["latin"],
  weight: "400",
});

type RegistryHeroProps = {
  /** Compact title and no subtitle, used once results are showing. */
  compact: boolean;
};

export function RegistryHero({ compact }: RegistryHeroProps) {
  return (
    <div
      className={
        compact
          ? "mb-4 text-center"
          : "flex flex-col items-center justify-end pb-3 text-center"
      }
    >
      <Link href="/registry">
        <h1
          className={`text-4xl font-semibold tracking-tight ${compact ? "sm:text-4xl" : "sm:text-5xl"} text-carrot-brand ${forum.className}`}
        >
          Carrot Mapping Registry
        </h1>
      </Link>
      {!compact && (
        <p className="mt-2 text-sm text-muted-foreground sm:text-base">
          Explore and reuse published mappings from source terms to OMOP
          concepts.
        </p>
      )}
    </div>
  );
}
