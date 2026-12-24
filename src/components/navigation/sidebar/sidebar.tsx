"use client";

import * as React from "react";

import { NAV_ITEMS } from "~/components/navigation/sidebar/nav-items";
import { SidebarItems } from "~/components/navigation/sidebar/sidebar-items";
import { SidebarUser } from "~/components/navigation/sidebar/sidebar-user";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "~/components/ui/sidebar";
import { useSession } from "~/context/SessionProvider";
import type { Role } from "@prisma/client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { BrandLogo } from "~/components/brand/brand-mark";
import { SidebarDemoNotice } from "~/components/navigation/sidebar/sidebar-demo-notice";
import {
  type DatabaseNotice,
  SidebarDatabaseNotice,
} from "~/components/navigation/sidebar/sidebar-database-notice";
import { useDemo } from "~/context/DemoProvider";
import { api } from "~/trpc/react";

/** Background jobs fail while nobody clicks anything, so ask now and then. */
const ATTENTION_POLL_MS = 5 * 60_000;

export function SidebarComponent({
  role,
  databaseNotice,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  role: Role;
  /** Pending or failed migrations; only passed for administrators. */
  databaseNotice?: DatabaseNotice | null;
}) {
  const t = useTranslations();
  const { data: session } = useSession();
  const demo = useDemo();
  const isAdmin = role == "ADMINISTRATOR";
  const { data: attention } = api.admin.attention.useQuery(undefined, {
    enabled: isAdmin,
    refetchInterval: ATTENTION_POLL_MS,
  });
  // The dashboard layout only renders for signed-in users.
  if (!session) return null;

  const warnings: Record<string, string> = {};
  if (attention?.directories) {
    warnings["/dashboard/settings"] = t("admin.attention.directories", {
      count: attention.directories,
    });
  }
  if (attention?.webhooks) {
    warnings["/dashboard/webhooks"] = t("admin.attention.webhooks", {
      count: attention.webhooks,
    });
  }

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              size="lg"
              className="hover:bg-transparent active:bg-transparent"
            >
              <Link
                href="/dashboard/home"
                aria-label={t("components.navigation.home")}
              >
                <BrandLogo markClassName="size-7" />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarItems items={NAV_ITEMS.navMain} />
        <SidebarItems
          title={"common.sidebar.inventory"}
          items={NAV_ITEMS.navInventory}
        />
        <SidebarItems
          title={"common.sidebar.organisation"}
          items={NAV_ITEMS.navOrganisation}
        />
        {isAdmin && (
          <SidebarItems
            title={"common.sidebar.admin"}
            items={NAV_ITEMS.navAdmin}
            warnings={warnings}
          />
        )}
      </SidebarContent>
      <SidebarFooter>
        {isAdmin && databaseNotice && (
          <SidebarDatabaseNotice notice={databaseNotice} />
        )}
        {demo && (
          <SidebarDemoNotice resetIntervalMinutes={demo.resetIntervalMinutes} />
        )}
        <SidebarUser session={session} />
      </SidebarFooter>
    </Sidebar>
  );
}
