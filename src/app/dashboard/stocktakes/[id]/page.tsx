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
  const [t, exists] = await Promise.all([
    getTranslations(),
    api.stocktake.exists({ id }).catch(() => false),
  ]);
  if (!exists) notFound();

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
