"use client";

import * as React from "react";
import {
  IconMail,
  IconDeviceDesktop,
  IconKey,
  IconLogout,
  IconMoon,
  IconSelector,
  IconSettings,
  IconSun,
} from "@tabler/icons-react";
import type { Session } from "~/server/auth/session";
import { useTheme } from "next-themes";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "~/components/ui/sidebar";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { UserAvatar } from "~/components/user-avatar";
import { showInventoryError } from "~/components/inventory/errors";
import { ChangePasswordDialog } from "~/components/navigation/sidebar/change-password-dialog";
import { api } from "~/trpc/react";

export function SidebarUser({ session }: { session: Session | null }) {
  const { isMobile } = useSidebar();
  const { theme, setTheme } = useTheme();
  const t = useTranslations();
  const utils = api.useUtils();
  const profile = api.profile.get.useQuery();
  const [changingPassword, setChangingPassword] = React.useState(false);
  const setDigest = api.profile.setLowStockDigest.useMutation({
    onMutate: ({ enabled }) =>
      utils.profile.get.setData(undefined, (old) =>
        old ? { ...old, lowStockDigest: enabled } : old,
      ),
    onError: (error, { enabled }) => {
      utils.profile.get.setData(undefined, (old) =>
        old ? { ...old, lowStockDigest: !enabled } : old,
      );
      showInventoryError(t, error);
    },
  });
  if (!session) return;

  const userName = session.user.userName;
  const name = session.user.displayName ?? userName;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <UserAvatar name={name} image={session.user.image} />
              <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{name}</span>
                {userName && userName !== name && (
                  <span className="text-muted-foreground truncate text-xs">
                    {userName}
                  </span>
                )}
              </span>
              <IconSelector
                className="text-muted-foreground ml-auto size-4"
                aria-hidden="true"
              />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={8}
          >
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <IconSettings aria-hidden="true" />
                {t("common.sidebar.settings")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="min-w-48 rounded-lg">
                <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                  {t("components.userMenu.theme")}
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={theme ?? "system"}
                  onValueChange={setTheme}
                >
                  <DropdownMenuRadioItem value="light">
                    <IconSun aria-hidden="true" />
                    {t("components.userMenu.light")}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <IconMoon aria-hidden="true" />
                    {t("components.userMenu.dark")}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <IconDeviceDesktop aria-hidden="true" />
                    {t("components.userMenu.system")}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                  {t("components.userMenu.notifications")}
                </DropdownMenuLabel>
                <DropdownMenuCheckboxItem
                  checked={profile.data?.lowStockDigest ?? false}
                  disabled={!profile.data}
                  onCheckedChange={(enabled) =>
                    setDigest.mutate({ enabled: enabled === true })
                  }
                  onSelect={(event) => event.preventDefault()}
                >
                  <IconMail aria-hidden="true" />
                  {t("components.userMenu.lowStockDigest")}
                </DropdownMenuCheckboxItem>
                {profile.data && !profile.data.email && (
                  <p className="text-muted-foreground max-w-56 px-2 pb-1.5 text-xs">
                    {t("components.userMenu.noEmail")}
                  </p>
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {/* directory users change it in LDAP/AD */}
            {profile.data?.localAccount && (
              <DropdownMenuItem onSelect={() => setChangingPassword(true)}>
                <IconKey aria-hidden="true" />
                {t("components.userMenu.changePassword")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href={"/logout"}>
                <IconLogout aria-hidden="true" />
                {t("common.sidebar.logout")}
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {changingPassword && (
          <ChangePasswordDialog
            userName={userName}
            setOpen={setChangingPassword}
          />
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
