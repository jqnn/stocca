import { PageBody, SiteHeader, SiteTitle } from "~/components/ui/site-header";
import UsersTable from "~/app/dashboard/(admin)/users/table";
import { getTranslations } from "next-intl/server";
import { api, HydrateClient } from "~/trpc/server";
import { auth } from "~/server/auth";
import { ADMIN_USER_NAME } from "~/server/seed";

// Access is restricted to ADMINISTRATORs by the (admin) layout.
export default async function UsersPage() {
  const t = await getTranslations();
  const session = await auth();

  void api.user.findAll.prefetch();
  void api.settings.get.prefetch();

  return (
    <>
      <SiteHeader>
        <SiteTitle title={t("common.sidebar.users")} as="p" />
      </SiteHeader>

      <PageBody>
        <HydrateClient>
          <UsersTable
            currentUserId={Number(session?.user.id)}
            protectedUserNames={[ADMIN_USER_NAME]}
          />
        </HydrateClient>
      </PageBody>
    </>
  );
}
