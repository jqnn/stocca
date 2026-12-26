import { type Metadata } from "next";
import { SessionProvider } from "~/context/SessionProvider";
import { type ReactNode } from "react";
import { auth } from "~/server/auth";
import { redirect } from "next/navigation";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";
import { PageSlot } from "~/components/page-slot";
import { NavigationWatch } from "~/components/navigation/navigation-watch";
import { SidebarComponent } from "~/components/navigation/sidebar/sidebar";
import { api, HydrateClient } from "~/trpc/server";
import { DemoProvider } from "~/context/DemoProvider";
import { getDemoConfig } from "~/server/demo/config";
import { inspectDatabaseCached } from "~/server/database/migrations";
import type { DatabaseNotice } from "~/components/navigation/sidebar/sidebar-database-notice";

/** Pending or failed migrations, or null when there is nothing to do. */
async function databaseNoticeOf(): Promise<DatabaseNotice | null> {
  const inspection = await inspectDatabaseCached();
  if (inspection.state !== "managed") return null;
  const count = (state: string) =>
    inspection.migrations.filter((migration) => migration.state === state)
      .length;
  const notice = { pending: count("pending"), failed: count("failed") };
  return notice.pending > 0 || notice.failed > 0 ? notice : null;
}

export const metadata: Metadata = {
  title: "Dashboard",
};

export default async function DashboardLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/");
  }

  // Loaded on the server (with the request cookies) instead of via a client suspense query,
  // which would run during SSR without cookies. Fails if the user no longer exists.
  const role = await api.user.getRole().catch(() => null);
  if (!role) {
    redirect("/logout");
  }

  const demo = getDemoConfig();
  const [databaseNotice] = await Promise.all([
    role === "ADMINISTRATOR" ? databaseNoticeOf() : null,
    // Used by the sidebar and by the pages. The sidebar becomes interactive
    // first; if it had to load them itself, the answer could arrive before
    // React has taken over the page, which would then not match its HTML.
    api.profile.get.prefetch(),
    api.user.getRole.prefetch(),
    api.settings.shared.prefetch(),
  ]);

  return (
    <SessionProvider session={session}>
      <DemoProvider
        demo={
          demo.enabled
            ? { resetIntervalMinutes: demo.resetIntervalMinutes }
            : null
        }
      >
        <NavigationWatch />
        <HydrateClient>
          <SidebarProvider>
            <SidebarComponent
              variant="inset"
              role={role}
              databaseNotice={databaseNotice}
            />
            <SidebarInset className="@container/main">
              <PageSlot>{children}</PageSlot>
            </SidebarInset>
          </SidebarProvider>
        </HydrateClient>
      </DemoProvider>
    </SessionProvider>
  );
}
