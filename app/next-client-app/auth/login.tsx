"use client";

import { signIn, signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { LogIn, LogOut } from "lucide-react";

export const LoginButton = () => {
  return (
    <Button variant={"ghost"} onClick={() => signIn()}>
      <LogIn className="icon-sm mr-2" />
      Sign in
    </Button>
  );
};

export const LogoutMenuItem = () => {
  return (
    <DropdownMenuItem onSelect={() => signOut({ callbackUrl: "/" })}>
      <LogOut />
      Sign Out
    </DropdownMenuItem>
  );
};
