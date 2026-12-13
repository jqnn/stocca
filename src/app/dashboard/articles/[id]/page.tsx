import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import { api, HydrateClient } from "~/trpc/server";
import { parseRouteId } from "~/lib/validators";
import { ArticleDetail } from "~/app/dashboard/articles/[id]/article-detail";

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = parseRouteId((await params).id);
  if (!id) notFound();
  const [t, article] = await Promise.all([
    getTranslations(),
    api.article.get({ id }).catch(() => null),
  ]);
  if (!article) notFound();

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.articles")} as="p" />
      </SiteHeader>
      <PageBody>
        <HydrateClient>
          <ArticleDetail id={id} />
        </HydrateClient>
      </PageBody>
    </>
  );
}
