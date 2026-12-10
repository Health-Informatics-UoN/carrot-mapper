import { Settings, User as UserIcon } from "lucide-react";
import Link from "next/link";

import { LogoutMenuItem } from "@/auth/logout-button";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export async function UserMenu({
  id,
  username,
}: {
  id?: number;
  username?: string;
}) {
  if (!username) {
    return null;
  }

  const initials =
    username
      ?.split(" ")
      .map((word) => word[0].toUpperCase())
      .join("") ?? "";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="group p-1 rounded-full">
          <Avatar>
            <AvatarFallback className="dark:text-white bg-gray-200 dark:bg-gray-800 transition-colors">
              {initials}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuLabel>My Account</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {id && (
            <Link href={`/users/${id}/`} passHref>
              <DropdownMenuItem asChild>
                <button className="flex items-center w-full">
                  <UserIcon />
                  <span>My Profile</span>
                </button>
              </DropdownMenuItem>
            </Link>
          )}
          <Link href="/password-reset" passHref>
            <DropdownMenuItem asChild>
              <button className="flex items-center w-full">
                <Settings />
                <span>Reset Password</span>
              </button>
            </DropdownMenuItem>
          </Link>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <LogoutMenuItem />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
