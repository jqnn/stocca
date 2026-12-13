import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { HydrateClient } from "~/trpc/server";
import { ReorderView } from "~/app/dashboard/reorder/reorder-view";

export default async function Page() {
  const t = await getTranslations();
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.reorder")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <ReorderView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
