import { Forbidden } from "@/components/core/Forbidden";
import { NavGroup } from "@/components/core/nav-group";
import { Folders } from "lucide-react";
import { Boundary } from "@/components/core/boundary";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { InfoItem } from "@/components/core/InfoItem";
import Link from "next/link";
import { getProject } from "@/api/projects";
import { AvatarList } from "@/components/core/avatar-list";
import { DescriptionPopover } from "@/components/core/DescriptionPopover";
import { ReactNode } from "react";
import { LocalDateTime } from "@/components/core/LocalDateTime";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = await params;
  const project = await getProject(resolvedParams.id);
  return {
    title: `${project?.name} | Carrot Mapper`,
    description: `Project details for ${project?.name}`,
  };
}

interface LayoutProps {
  params: Promise<{ id: string }>;
  children: ReactNode;
}

const items = [
  {
    name: "Datasets",
    slug: "",
    iconName: "Database",
  },
  {
    name: "Edit Details",
    slug: "details",
    iconName: "Edit",
  },
];

export default async function DatasetLayout({ params, children }: LayoutProps) {
  const resolvedParams = await params; // Await the promise to extract the actual value
  const project = await getProject(resolvedParams.id);

  if (!project) {
    return <Forbidden />;
  }

  return (
    <div className="space-y-2">
      <div className="flex font-semibold text-xl items-center space-x-2">
        <Folders />
        <Link href={`/projects`}>
          <h2>Projects</h2>
        </Link>
        <h2>{"/"}</h2>
        <Folders className="text-orange-700" />
        <h2>{project?.name}</h2>
        <DescriptionPopover
          description={project.description}
          title="Project description"
        />
      </div>

      <div className="flex flex-col md:flex-row md:items-center text-sm space-y-2 md:space-y-0 divide-y md:divide-y-0 md:divide-x">
        <InfoItem
          label="Created"
          value={
            <LocalDateTime
              value={project.created_at}
              pattern="MMM dd, yyyy h:mm a"
            />
          }
          className="py-1 md:py-0 md:pr-3"
        />
      </div>
      <div className="hidden md:flex flex-col md:flex-row md:items-center h-7 text-sm space-y-2 md:space-y-0 divide-y md:divide-y-0 md:divide-x">
        <div className="flex items-center gap-2 text-muted-foreground">
          Members:{" "}
          <AvatarList
            members={[...project.members].filter(
              (member, index, self) =>
                index === self.findIndex((m) => m.id === member.id),
            )}
          />
        </div>
        <div className="flex items-center gap-2 text-muted-foreground md:pl-3">
          Admins:{" "}
          <AvatarList
            members={[...project.admins].filter(
              (member, index, self) =>
                index === self.findIndex((m) => m.id === member.id),
            )}
          />
        </div>
      </div>
      {/* "Navs" group */}
      <div className="flex justify-between">
        <NavGroup
          path={`/projects/${resolvedParams.id}`}
          items={[
            ...items.map((x) => ({
              text: x.name,
              slug: x.slug,
              iconName: x.iconName,
            })),
          ]}
        />
      </div>
      <Boundary>
        <Suspense fallback={<Skeleton className="h-full w-full" />}>
          {children}
        </Suspense>
      </Boundary>
    </div>
  );
}
