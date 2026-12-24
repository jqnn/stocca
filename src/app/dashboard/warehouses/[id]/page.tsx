import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { parseRouteId } from "~/lib/validators";
import { WarehouseDetail } from "~/app/dashboard/warehouses/[id]/warehouse-detail";

export default async function WarehousePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = parseRouteId((await params).id);
  if (!id) notFound();
  const [t, warehouse] = await Promise.all([
    getTranslations(),
    api.warehouse.get({ id }).catch(() => null),
  ]);
  if (!warehouse) notFound();
  await api.warehouse.members.prefetch({ id });

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.warehouses")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <WarehouseDetail id={id} />
        </HydrateClient>
      </PageBody>
    </>
  );
}
