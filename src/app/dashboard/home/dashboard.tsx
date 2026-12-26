"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useNow, useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconBarcode,
  IconChevronRight,
  IconCircleCheck,
  IconPackageExport,
  IconPackageImport,
  IconShoppingCart,
  IconStack2,
} from "@tabler/icons-react";
import { api, type RouterOutputs } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { DataView } from "~/components/states/data-view";
import { RowsSkeleton } from "~/components/states/skeletons";
import { NoWarehouses } from "~/components/inventory/no-warehouses";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { useActiveWarehouse } from "~/components/inventory/use-active-warehouse";
import {
  BookingTypeBadge,
  CompactNumber,
  Quantity,
  ReservedNote,
} from "~/components/inventory/format";
import { cn } from "~/lib/utils";

function Stat({
  label,
  value,
  icon: Icon,
  tone = "default",
  href,
}: {
  label: string;
  /** Undefined while it loads. */
  value: number | undefined;
  icon: typeof IconStack2;
  tone?: "default" | "warning" | "danger";
  href?: string;
}) {
  const content = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "grid size-9 place-items-center rounded-lg [&_svg]:size-5",
          tone === "warning" && Boolean(value)
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : tone === "danger" && Boolean(value)
              ? "bg-destructive/10 text-destructive"
              : "bg-muted text-muted-foreground",
        )}
      >
        <Icon />
      </span>
      <span className="font-display text-2xl font-semibold tabular-nums">
        {value === undefined ? (
          <span className="flex h-8 items-center">
            <Skeleton className="h-6 w-12" />
          </span>
        ) : (
          <CompactNumber value={value} />
        )}
      </span>
      <span className="text-muted-foreground text-sm">{label}</span>
    </>
  );
  const className =
    "bg-card flex flex-col gap-2 rounded-xl border p-4 transition-colors";
  return href ? (
    <Link
      href={href}
      className={cn(
        className,
        "hover:bg-muted/40 focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]",
      )}
    >
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

type SummaryData = RouterOutputs["booking"]["summary"];

/**
 * Figures and lists of a warehouse. Without `data` they are still loading:
 * labels and headings are already right, only the values are missing.
 */
function Summary({ data }: { data?: SummaryData }) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });

  return (
    <div className="flex flex-col gap-8">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat
          label={t("home.stats.inStock")}
          value={data?.inStock}
          icon={IconStack2}
          href="/dashboard/stock"
        />
        <Stat
          label={t("home.stats.belowMinimum")}
          value={data?.belowMinimum}
          icon={IconAlertTriangle}
          tone="warning"
          href="/dashboard/reorder"
        />
        <Stat
          label={t("home.stats.ordered")}
          value={data?.ordered}
          icon={IconShoppingCart}
          href="/dashboard/reorder"
        />
        <Stat
          label={t("home.stats.negative")}
          value={data?.negative}
          icon={IconAlertTriangle}
          tone="danger"
          href="/dashboard/stock"
        />
        <Stat
          label={t("home.stats.withdrawalsToday")}
          value={data?.withdrawalsToday}
          icon={IconPackageExport}
        />
        <Stat
          label={t("home.stats.receiptsToday")}
          value={data?.receiptsToday}
          icon={IconPackageImport}
        />
      </div>

      {data?.canBook === false && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
          {t("inventory.readOnly")}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">
              {t("common.sidebar.reorder")}
            </h2>
            <Link
              href="/dashboard/reorder"
              className="text-muted-foreground hover:text-foreground inline-flex items-center text-sm"
            >
              {t("home.all")}
              <IconChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          {!data ? (
            <RowsSkeleton rowClassName="px-4 py-2.5" trailing="w-10" />
          ) : data.reorder.length === 0 ? (
            <p className="text-muted-foreground flex items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-8 text-sm">
              <IconCircleCheck
                className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              {t("inventory.reorder.empty")}
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {data.reorder.map((row) => (
                <li
                  key={row.article.id}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm"
                >
                  <Link
                    href={`/dashboard/articles/${row.article.id}`}
                    className="min-w-0 flex-1 truncate font-medium hover:underline"
                  >
                    {row.article.name}
                  </Link>
                  <ReservedNote reserved={row.reserved} className="shrink-0" />
                  <Quantity
                    value={row.quantity}
                    minQuantity={row.minQuantity}
                    reserved={row.reserved}
                  />
                  <span className="text-muted-foreground text-xs tabular-nums">
                    / {format.number(row.minQuantity)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">
              {t("home.recent")}
            </h2>
            <Link
              href="/dashboard/bookings"
              className="text-muted-foreground hover:text-foreground inline-flex items-center text-sm"
            >
              {t("home.all")}
              <IconChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          {!data ? (
            <RowsSkeleton rowClassName="px-4 py-2.5" trailing="w-20" />
          ) : data.recent.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
              {t("inventory.journal.empty")}
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {data.recent.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm"
                >
                  <BookingTypeBadge type={entry.type} />
                  <Link
                    href={`/dashboard/articles/${entry.article.id}`}
                    className="min-w-0 flex-1 truncate hover:underline"
                  >
                    {entry.article.name}
                  </Link>
                  <Quantity value={entry.quantity} signed />
                  <time
                    dateTime={entry.createdAt.toISOString()}
                    className="text-muted-foreground hidden w-24 text-right text-xs sm:block"
                  >
                    {format.relativeTime(entry.createdAt, now)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export function Dashboard({ name }: { name: string }) {
  const t = useTranslations();
  const { warehouses, active, setActive, boxQuery, none } =
    useActiveWarehouse();
  const summary = api.booking.summary.useQuery(
    { warehouseId: active?.id ?? 0 },
    { enabled: active !== null, placeholderData: (previous) => previous },
  );

  return (
    <>
      <div className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <h1
            className="font-display line-clamp-2 text-2xl font-semibold tracking-tight wrap-anywhere"
            title={name}
          >
            {t("home.greeting", { name })}
          </h1>
          <p className="text-muted-foreground mt-1.5 text-sm">
            {t("home.description")}
          </p>
        </div>
        {!none && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <WarehouseSelect
              warehouses={warehouses}
              value={active?.id ?? null}
              onChange={(id) => id && setActive(id)}
            />
            <Button asChild size="lg">
              <Link href="/dashboard/scan">
                <IconBarcode aria-hidden="true" />
                {t("common.sidebar.scan")}
              </Link>
            </Button>
          </div>
        )}
      </div>

      {none ? (
        <NoWarehouses />
      ) : (
        <DataView
          query={boxQuery(summary, active?.id ?? null)}
          errorTitle={t("errors.load.summary")}
          skeleton={<Summary />}
        >
          {(data) => <Summary data={data} />}
        </DataView>
      )}
    </>
  );
}
