import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { ScanView } from "~/app/dashboard/scan/scan-view";

export default async function ScanPage() {
  const t = await getTranslations();

  await Promise.all([
    api.profile.get.prefetch(),
    api.warehouse.list.prefetch({}),
  ]);

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.scan")} />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <ScanView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
