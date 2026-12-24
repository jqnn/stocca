import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { HydrateClient } from "~/trpc/server";
import { WarehousesView } from "~/app/dashboard/warehouses/warehouses-view";

export default async function Page() {
  const t = await getTranslations();
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.warehouses")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <Suspense>
            <WarehousesView />
          </Suspense>
        </HydrateClient>
      </PageBody>
    </>
  );
}
