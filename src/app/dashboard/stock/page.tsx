import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { StockView } from "~/app/dashboard/stock/stock-view";

export default async function Page() {
  const t = await getTranslations();
  // Inputs must match the first requests of the client component.
  await Promise.all([
    api.warehouse.list.prefetch({}),
    api.stock.page.prefetchInfinite({
      warehouseId: null,
      categoryId: null,
      filter: "all",
    }),
  ]);
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.stock")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <StockView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
