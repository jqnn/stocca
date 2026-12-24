import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { KitsView } from "~/app/dashboard/kits/kits-view";

export default async function Page() {
  const t = await getTranslations();
  await Promise.all([
    api.profile.get.prefetch(),
    api.warehouse.list.prefetch({}),
  ]);
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.kits")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <KitsView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
