"use client";

import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import { FileJson, FileSpreadsheet, FileText } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { requestFile } from "@/api/files";
import { enableMappingsRegistryFeatures } from "@/constants";

type Props = { scanreportId: string };

export function ActionsDownloadMenu({ scanreportId }: Props) {
  const router = useRouter();

  const handleDownload = async (
    fileType: FileTypeFormat | "application/json_v1" | "application/json_v2",
  ) => {
    const resp = await requestFile(Number(scanreportId), fileType);
    if (resp.success) {
      router.push(`/scanreports/${scanreportId}/downloads`);
      if (resp.warning) {
        toast.warning(`File requested. ${resp.warning}`, { duration: 15000 });
      } else {
        toast.success("File requested.");
      }
    } else {
      toast.error(`Error downloading file: ${resp.errorMessage}`);
    }
  };

  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Downloads</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => handleDownload("application/json_v1")}>
        <FileJson />
        Mapping JSON
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => handleDownload("application/json_v2")}>
        <FileJson />
        Mapping JSON V2
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => handleDownload("text/csv")}>
        <FileSpreadsheet />
        Mapping CSV
      </DropdownMenuItem>
      {enableMappingsRegistryFeatures === "true" && (
        <DropdownMenuItem onSelect={() => handleDownload("text/x-sssom+tsv")}>
          <FileText />
          Mapping SSSOM
        </DropdownMenuItem>
      )}
    </DropdownMenuGroup>
  );
}
