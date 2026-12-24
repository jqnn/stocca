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

/** Every entry of the sidebar; also names the page while it loads. */
export const NAV_ITEMS = {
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
