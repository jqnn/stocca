"use client";

import * as React from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import {
  IconHistory,
  IconLogin,
  IconSearch,
  IconSettings,
  IconShieldX,
  IconUser,
  IconBuildingWarehouse,
  IconPackage,
} from "@tabler/icons-react";
import { api, type RouterOutputs } from "~/trpc/react";
import { Input } from "~/components/ui/input";
import { SegmentedControl } from "~/components/ui/segmented-control";
import { DataView } from "~/components/states/data-view";
import { RowsSkeleton } from "~/components/states/skeletons";
import { NoResults } from "~/components/states/no-results";
import { LoadMore } from "~/components/states/load-more";
import { EmptyState } from "~/components/ui/empty-state";
import {
  AUDIT_CATEGORY_NAMES,
  AUDIT_PAGE_SIZE,
  auditCategoryOf,
  type AuditCategory,
} from "~/lib/audit";
import { messageKey, type Translator } from "~/lib/i18n";
import { cn } from "~/lib/utils";
import { Section } from "~/app/dashboard/(admin)/overview/section";
import { useDebounced } from "~/hooks/use-debounced";

type Entry = RouterOutputs["admin"]["auditLog"]["entries"][number];
type CategoryFilter = AuditCategory | "all";

const CATEGORY_ICONS: Record<AuditCategory, typeof IconLogin> = {
  auth: IconLogin,
  users: IconUser,
  warehouses: IconBuildingWarehouse,
  catalog: IconPackage,
  system: IconSettings,
};

export function AuditLog() {
  const t = useTranslations();
  const [category, setCategory] = React.useState<CategoryFilter>("all");
  const [search, setSearch] = React.useState("");
  const query = useDebounced(search.trim());

  // Only set keys are sent so the first request matches the server prefetch.
  const input = {
    limit: AUDIT_PAGE_SIZE,
    ...(category !== "all" && { category }),
    ...(query && { search: query }),
  };
  const log = api.admin.auditLog.useInfiniteQuery(input, {
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    placeholderData: (previous) => previous,
  });

  const entries = log.data?.pages.flatMap((page) => page.entries) ?? [];
  const filtered = category !== "all" || query !== "";

  return (
    <Section
      title={t("admin.audit.title")}
      description={t("admin.audit.description")}
      actions={
        <div className="relative w-full sm:w-64">
          <IconSearch
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("admin.audit.search")}
            aria-label={t("admin.audit.search")}
            className="pl-9"
          />
        </div>
      }
    >
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <SegmentedControl
          label={t("admin.audit.category")}
          value={category}
          onValueChange={setCategory}
          options={[
            { value: "all", label: t("admin.audit.categories.all") },
            ...AUDIT_CATEGORY_NAMES.map((name) => ({
              value: name,
              label: t(`admin.audit.categories.${name}`),
            })),
          ]}
        />
      </div>

      <DataView
        // a failed "load more" is reported next to its button
        query={{ ...log, error: log.isFetchNextPageError ? null : log.error }}
        errorTitle={t("errors.load.audit")}
        skeleton={
          <RowsSkeleton
            rows={6}
            rowClassName="h-14 px-4 py-3"
            leading="size-8 rounded-full"
          />
        }
        isEmpty={() => entries.length === 0}
        empty={
          filtered ? (
            <NoResults
              query={query}
              onClear={() => {
                setSearch("");
                setCategory("all");
              }}
            />
          ) : (
            <EmptyState
              icon={<IconHistory />}
              title={t("admin.audit.empty")}
              description={t("admin.audit.emptyHint")}
            />
          )
        }
      >
        {() => (
          <div className="flex flex-col gap-4">
            <ol className="bg-card divide-y rounded-lg border">
              {entries.map((entry) => (
                <AuditRow key={entry.id} entry={entry} />
              ))}
            </ol>
            <LoadMore query={log} label={t("admin.audit.loadMore")} />
          </div>
        )}
      </DataView>
    </Section>
  );
}

/** "from → to" for role changes; null for other details. */
function describeChange(t: Translator, details: Entry["details"]) {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return null;
  }
  const { from, to } = details as { from?: unknown; to?: unknown };
  if (typeof from !== "string" || typeof to !== "string") return null;

  const label = (role: string) => {
    const lower = role.toLowerCase();
    const key = messageKey(`common.roles.${lower}`);
    if (t.has(key)) return t(key);
    const warehouseKey = messageKey(`common.warehouseRoles.${lower}`);
    return t.has(warehouseKey) ? t(warehouseKey) : role;
  };
  return t("admin.audit.change", { from: label(from), to: label(to) });
}

function AuditRow({ entry }: { entry: Entry }) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });

  const category = auditCategoryOf(entry.action);
  const failed = entry.action === "LOGIN_FAILED";
  const Icon = failed
    ? IconShieldX
    : category
      ? CATEGORY_ICONS[category]
      : IconHistory;

  const key = messageKey(`admin.audit.actions.${entry.action}`);
  const values = {
    actor: entry.actorName ?? t("admin.audit.someone"),
    target: entry.targetName ?? t("admin.audit.unknown"),
  };
  const text = t.has(key)
    ? // The key is only known at runtime; every action message takes the
      // same `actor`/`target` placeholders and a `<b>` tag.
      (t.rich as (key: string, values: object) => React.ReactNode)(key, {
        ...values,
        b: (chunks: React.ReactNode) => (
          <strong className="text-foreground font-medium">{chunks}</strong>
        ),
      })
    : entry.action;
  const change = describeChange(t, entry.details);

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 grid size-8 shrink-0 place-items-center rounded-full [&_svg]:size-4",
          failed
            ? "bg-destructive/10 text-destructive"
            : "bg-muted text-muted-foreground",
        )}
      >
        <Icon />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-muted-foreground text-sm wrap-anywhere">{text}</p>
        {(change ?? entry.warehouseName) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            {change && (
              <span className="bg-accent text-accent-foreground rounded px-1.5 py-0.5 font-medium">
                {change}
              </span>
            )}
            {entry.warehouseName && (
              <span
                className="bg-muted text-muted-foreground inline-flex max-w-64 min-w-0 items-center gap-1 rounded px-1.5 py-0.5"
                title={entry.warehouseName}
              >
                <IconBuildingWarehouse
                  className="size-3 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">{entry.warehouseName}</span>
              </span>
            )}
          </div>
        )}
      </div>
      <time
        dateTime={entry.createdAt.toISOString()}
        title={format.dateTime(entry.createdAt, {
          dateStyle: "medium",
          timeStyle: "medium",
        })}
        className="text-muted-foreground shrink-0 pt-0.5 text-xs whitespace-nowrap tabular-nums"
        // the server's "seconds ago" is a moment older than the browser's
        suppressHydrationWarning
      >
        {format.relativeTime(entry.createdAt, now)}
      </time>
    </li>
  );
}
