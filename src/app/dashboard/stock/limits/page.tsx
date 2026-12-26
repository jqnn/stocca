import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { HydrateClient } from "~/trpc/server";
import { parseRouteId } from "~/lib/validators";
import { LimitsView } from "~/app/dashboard/stock/limits/limits-view";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ warehouse?: string | string[] }>;
}) {
  const [t, { warehouse }] = await Promise.all([
    getTranslations(),
    searchParams,
  ]);
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.stock")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <LimitsView
            initialWarehouseId={
              typeof warehouse === "string" ? parseRouteId(warehouse) : null
            }
          />
        </HydrateClient>
      </PageBody>
    </>
  );
}
