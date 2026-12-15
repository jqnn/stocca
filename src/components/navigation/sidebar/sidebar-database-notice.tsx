import Link from "next/link";
import { useTranslations } from "next-intl";
import { IconDatabaseExclamation } from "@tabler/icons-react";

/** What the database still needs, as computed by the dashboard layout. */
export type DatabaseNotice = { pending: number; failed: number };

/**
 * Tells administrators that migrations are pending or failed and links to
 * the database section of the settings.
 */
export function SidebarDatabaseNotice({ notice }: { notice: DatabaseNotice }) {
  const t = useTranslations("admin.settings.database.notice");

  return (
    <aside
      aria-labelledby="database-notice-title"
      className="bg-sidebar-accent/60 border-sidebar-border flex flex-col gap-2 rounded-lg border p-3 text-xs group-data-[collapsible=icon]:hidden"
    >
      <p
        id="database-notice-title"
        className="text-sidebar-foreground flex items-center gap-1.5 text-sm font-semibold"
      >
        <IconDatabaseExclamation
          className={
            notice.failed > 0
              ? "text-destructive size-4"
              : "size-4 text-amber-600 dark:text-amber-400"
          }
          aria-hidden="true"
        />
        {t("title")}
      </p>
      <p className="text-muted-foreground text-pretty">
        {notice.failed > 0
          ? t("failed", { count: notice.failed })
          : t("pending", { count: notice.pending })}
      </p>
      <Link
        href="/dashboard/settings#database"
        className="text-primary focus-visible:ring-ring/50 -ml-0.5 w-fit rounded-sm px-0.5 font-medium outline-none hover:underline focus-visible:ring-[3px]"
      >
        {t("link")}
      </Link>
    </aside>
  );
}
