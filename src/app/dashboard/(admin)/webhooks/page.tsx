import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { WebhooksView } from "~/app/dashboard/(admin)/webhooks/webhooks-view";

// Access is restricted to ADMINISTRATORs by the (admin) layout.
export default async function Page() {
  const t = await getTranslations();
  await Promise.all([
    api.webhook.list.prefetch(),
    api.warehouse.list.prefetch({}),
  ]);
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.webhooks")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <WebhooksView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
