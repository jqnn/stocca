import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { parseRouteId } from "~/lib/validators";
import { StocktakeDetail } from "~/app/dashboard/stocktakes/[id]/stocktake-detail";

export default async function StocktakePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = parseRouteId((await params).id);
  if (!id) notFound();
  const [t, stocktake] = await Promise.all([
    getTranslations(),
    api.stocktake.get({ id }).catch(() => null),
  ]);
  if (!stocktake) notFound();

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.stocktakes")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <StocktakeDetail id={id} />
        </HydrateClient>
      </PageBody>
    </>
  );
}
