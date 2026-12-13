import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { HydrateClient } from "~/trpc/server";
import { StockView } from "~/app/dashboard/stock/stock-view";

export default async function Page() {
  const t = await getTranslations();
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
