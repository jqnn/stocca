"use client";

import { type Icon, IconAlertTriangle } from "@tabler/icons-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "~/components/ui/sidebar";
import {
  LIST_PAGES,
  useWarmPage,
} from "~/components/navigation/sidebar/use-warm-page";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { MessageKey } from "~/lib/i18n";

export function SidebarItems({
  items,
  title = null,
  warnings = {},
}: {
  items: readonly {
    title: MessageKey;
    url: string;
    icon?: Icon;
  }[];
  title?: MessageKey | null;
  /** Problems behind an entry, by its url; they stay until solved. */
  warnings?: Record<string, string>;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();
  const warm = useWarmPage();

  return (
    <SidebarGroup>
      {title && <SidebarGroupLabel>{t(title)}</SidebarGroupLabel>}

      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const active =
              pathname === item.url || pathname.startsWith(`${item.url}/`);
            const warning = warnings[item.url];
            return (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  tooltip={t(item.title)}
                >
                  <Link
                    href={item.url}
                    prefetch={LIST_PAGES.has(item.url) ? true : undefined}
                    onPointerEnter={() => warm(item.url)}
                    onPointerDown={() => warm(item.url)}
                    onFocus={() => warm(item.url)}
                    aria-current={active ? "page" : undefined}
                    onClick={() => isMobile && setOpenMobile(false)}
                  >
                    {item.icon && <item.icon aria-hidden="true" />}
                    <span>{t(item.title)}</span>
                    {warning && (
                      <span title={warning} className="ml-auto">
                        <IconAlertTriangle
                          className="size-4 text-amber-600 dark:text-amber-400"
                          aria-hidden="true"
                        />
                        <span className="sr-only">{warning}</span>
                      </span>
                    )}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
