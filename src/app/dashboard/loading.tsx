"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { NAV_ITEMS } from "~/components/navigation/sidebar/nav-items";
import { RowsSkeleton, TextSkeleton } from "~/components/states/skeletons";
import {
  PageBody,
  PageHeader,
  SiteHeader,
  SiteTitle,
} from "~/components/ui/site-header";
import { Skeleton } from "~/components/ui/skeleton";

const PAGES = Object.values(NAV_ITEMS).flat();

/** Pages whose heading is not the name of their sidebar entry. */
const OWN_HEADING = new Set<string>([
  "/dashboard/home",
  "/dashboard/scan",
  "/dashboard/overview",
  "/dashboard/settings",
]);

/** The page being opened: its name is already known, its content is not. */
export default function DashboardLoading() {
  const t = useTranslations();
  const pathname = usePathname();
  const page = PAGES.find(
    ({ url }) => pathname === url || pathname.startsWith(`${url}/`),
  );
  const heading =
    page && page.url === pathname && !OWN_HEADING.has(page.url)
      ? t(page.title)
      : null;

  return (
    <>
      <SiteHeader>
        {page && <SiteTitle title={t(page.title)} as="p" />}
      </SiteHeader>
      <PageBody>
        <PageHeader
          title={
            heading ?? (
              <span className="flex h-8 items-center">
                <Skeleton className="h-6 w-48" />
              </span>
            )
          }
          description={<TextSkeleton className="w-72" />}
        />
        <RowsSkeleton rows={5} rowClassName="h-12 px-4" />
      </PageBody>
    </>
  );
}
