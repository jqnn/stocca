"use client";

import * as React from "react";
import {
  IconBarcode,
  IconBuildingWarehouse,
  IconCalendarEvent,
  IconCategory,
  IconClipboardList,
  IconHistory,
  IconHome,
  IconKey,
  IconLayoutDashboard,
  IconLock,
  IconPackage,
  IconPackages,
  IconSettings,
  IconShoppingCart,
  IconStack2,
  IconUsers,
  IconWebhook,
} from "@tabler/icons-react";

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

const data = {
  navMain: [
    {
      title: "common.sidebar.home",
      url: "/dashboard/home",
      icon: IconHome,
    },
    {
      title: "common.sidebar.scan",
      url: "/dashboard/scan",
      icon: IconBarcode,
    },
  ],
  navInventory: [
    {
      title: "common.sidebar.articles",
      url: "/dashboard/articles",
      icon: IconPackage,
    },
    {
      title: "common.sidebar.kits",
      url: "/dashboard/kits",
      icon: IconPackages,
    },
    {
      title: "common.sidebar.stock",
      url: "/dashboard/stock",
      icon: IconStack2,
    },
    {
      title: "common.sidebar.bookings",
      url: "/dashboard/bookings",
      icon: IconHistory,
    },
    {
      title: "common.sidebar.reorder",
      url: "/dashboard/reorder",
      icon: IconShoppingCart,
    },
    {
      title: "common.sidebar.reservations",
      url: "/dashboard/reservations",
      icon: IconCalendarEvent,
    },
    {
      title: "common.sidebar.stocktakes",
      url: "/dashboard/stocktakes",
      icon: IconClipboardList,
    },
  ],
  navOrganisation: [
    {
      title: "common.sidebar.warehouses",
      url: "/dashboard/warehouses",
      icon: IconBuildingWarehouse,
    },
    {
      title: "common.sidebar.categories",
      url: "/dashboard/categories",
      icon: IconCategory,
    },
    {
      title: "common.sidebar.apiKeys",
      url: "/dashboard/api-keys",
      icon: IconKey,
    },
  ],
  navAdmin: [
    {
      title: "common.sidebar.overview",
      url: "/dashboard/overview",
      icon: IconLayoutDashboard,
    },
    {
      title: "common.sidebar.users",
      url: "/dashboard/users",
      icon: IconUsers,
    },
    {
      title: "common.sidebar.authMethods",
      url: "/dashboard/authentication",
      icon: IconLock,
    },
    {
      title: "common.sidebar.webhooks",
      url: "/dashboard/webhooks",
      icon: IconWebhook,
    },
    {
      title: "common.sidebar.settings",
      url: "/dashboard/settings",
      icon: IconSettings,
    },
  ],
} as const;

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
  // The dashboard layout only renders for signed-in users.
  if (!session) return null;

  const isAdmin = role == "ADMINISTRATOR";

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
        <SidebarItems items={data.navMain} />
        <SidebarItems
          title={"common.sidebar.inventory"}
          items={data.navInventory}
        />
        <SidebarItems
          title={"common.sidebar.organisation"}
          items={data.navOrganisation}
        />
        {isAdmin && (
          <SidebarItems title={"common.sidebar.admin"} items={data.navAdmin} />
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
