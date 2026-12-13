import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { HydrateClient } from "~/trpc/server";
import { BookingsView } from "~/app/dashboard/bookings/bookings-view";

export default async function Page() {
  const t = await getTranslations();
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.bookings")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <BookingsView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
