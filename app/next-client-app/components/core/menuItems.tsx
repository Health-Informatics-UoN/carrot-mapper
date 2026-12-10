import {
  BookMarked,
  Database,
  FileScan,
  FolderGit2,
  Folders,
  Library,
  LogIn,
  LucideIcon,
  Network,
  Upload,
} from "lucide-react";
import { enableMappingsRegistryFeatures } from "@/constants";

export interface SidebarItems {
  links: Array<{
    label: string;
    href: string;
    icon?: LucideIcon;
  }>;
  routes: Array<{
    label: string;
    href: string;
    icon?: LucideIcon;
  }>;
}

const registryItems =
  enableMappingsRegistryFeatures === "true"
    ? [{ label: "Mapping Registry", href: "/registry/", icon: Network }]
    : [];

export const sidebarItems: SidebarItems = {
  links: [
    { label: "Projects", href: "/projects/", icon: Folders },
    { label: "Datasets", href: "/datasets/", icon: Database },
    { label: "Scan Reports", href: "/scanreports/", icon: FileScan },
    {
      label: "Upload Scan Report",
      href: "/scanreports/create/",
      icon: Upload,
    },
    { label: "Vocabularies", href: "/vocabularies/", icon: Library },
    ...registryItems,
    {
      href: "https://carrot.ac.uk/documentation",
      icon: BookMarked,
      label: "Documentation",
    },
  ],
  routes: [
    ...registryItems,
    {
      label: "Documentation",
      href: "https://carrot.ac.uk/documentation",
      icon: BookMarked,
    },
    {
      label: "GitHub",
      href: "https://github.com/Health-Informatics-UoN/Carrot-Mapper",
      icon: FolderGit2,
    },
    {
      label: "Login",
      href: "/accounts/login/",
      icon: LogIn,
    },
  ],
};
