import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { StocktakesView } from "~/app/dashboard/stocktakes/stocktakes-view";

export default async function Page() {
  const t = await getTranslations();
  void api.profile.get.prefetch();
  void api.warehouse.list.prefetch({});
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.stocktakes")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <StocktakesView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
