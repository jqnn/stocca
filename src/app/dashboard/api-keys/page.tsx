import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { getPublicOrigin } from "~/server/public-url";
import { ApiKeysView } from "~/app/dashboard/api-keys/api-keys-view";

export default async function Page() {
  const t = await getTranslations();
  await api.apiKey.list.prefetch({ all: false });
  const origin = await getPublicOrigin();
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.apiKeys")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <ApiKeysView baseUrl={`${origin}/api/v1`} />
        </HydrateClient>
      </PageBody>
    </>
  );
}
