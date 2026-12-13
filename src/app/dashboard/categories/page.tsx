import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { HydrateClient } from "~/trpc/server";
import { CategoriesView } from "~/app/dashboard/categories/categories-view";

export default async function Page() {
  const t = await getTranslations();
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.categories")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <CategoriesView />
        </HydrateClient>
      </PageBody>
    </>
  );
}
