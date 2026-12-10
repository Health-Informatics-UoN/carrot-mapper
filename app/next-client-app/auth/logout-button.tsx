"use client";

import { signOut } from "next-auth/react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { LogOut } from "lucide-react";

export const LogoutMenuItem = () => {
  return (
    <DropdownMenuItem onSelect={() => signOut({ callbackUrl: "/" })}>
      <LogOut />
      Sign Out
    </DropdownMenuItem>
  );
};
