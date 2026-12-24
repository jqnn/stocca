import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { auth } from "~/server/auth";
import { Dashboard } from "~/app/dashboard/home/dashboard";

export default async function HomePage() {
  const [t, session] = await Promise.all([getTranslations(), auth()]);
  const name = session?.user?.displayName ?? session?.user?.userName ?? "";

  await Promise.all([
    api.profile.get.prefetch(),
    api.warehouse.list.prefetch({}),
  ]);

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.home")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <Dashboard name={name} />
        </HydrateClient>
      </PageBody>
    </>
  );
}
