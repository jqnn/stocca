import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { ArticlesView } from "~/app/dashboard/articles/articles-view";

export default async function ArticlesPage() {
  const t = await getTranslations();
  // The input must match the first request of the client component.
  await api.article.page.prefetchInfinite({
    categoryId: null,
    unprintedOnly: false,
    includeInactive: false,
  });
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
