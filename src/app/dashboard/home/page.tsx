import { getTranslations } from "next-intl/server";
import {
  PageBody,
  PageHeader,
  SiteHeader,
  SiteTitle,
} from "~/components/ui/site-header";
import { auth } from "~/server/auth";

export default async function HomePage() {
  const [t, session] = await Promise.all([getTranslations(), auth()]);
  const name = session?.user?.displayName ?? session?.user?.userName ?? "";

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.home")} as="p" />
      </SiteHeader>

      <PageBody>
        <PageHeader
          title={t("home.greeting", { name })}
          description={t("home.description")}
        />
      </PageBody>
    </>
  );
}
