import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { parseRouteId } from "~/lib/validators";
import { ReservationDetail } from "~/app/dashboard/reservations/[id]/reservation-detail";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = parseRouteId((await params).id);
  if (!id) notFound();
  const [t, found] = await Promise.all([
    getTranslations(),
    api.reservation.get({ id }).catch(() => null),
  ]);
  if (!found) notFound();

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.reservations")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <ReservationDetail id={id} />
        </HydrateClient>
      </PageBody>
    </>
  );
}
