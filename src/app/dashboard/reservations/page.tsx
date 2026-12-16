import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { ReservationsView } from "~/app/dashboard/reservations/reservations-view";

export default async function Page() {
  const t = await getTranslations();
  void api.profile.get.prefetch();
  void api.warehouse.list.prefetch({});
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.reservations")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <ReservationsView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
