import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { HydrateClient } from "~/trpc/server";
import { ArticlesView } from "~/app/dashboard/articles/articles-view";

export default async function ArticlesPage() {
  const t = await getTranslations();
  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.articles")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <Suspense>
            <ArticlesView />
          </Suspense>
        </HydrateClient>
      </PageBody>
    </>
  );
}
