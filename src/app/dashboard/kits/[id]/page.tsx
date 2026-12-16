import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { parseRouteId } from "~/lib/validators";
import { KitDetail } from "~/app/dashboard/kits/[id]/kit-detail";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = parseRouteId((await params).id);
  if (!id) notFound();
  const [t, found] = await Promise.all([
    getTranslations(),
    api.kit.get({ id }).catch(() => null),
  ]);
  if (!found) notFound();

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.kits")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <KitDetail id={id} />
        </HydrateClient>
      </PageBody>
    </>
  );
}
