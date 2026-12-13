"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useNow, useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconBarcode,
  IconBuildingWarehouse,
  IconChevronRight,
  IconPackageExport,
  IconPackageImport,
  IconShoppingCart,
  IconStack2,
} from "@tabler/icons-react";
import { api } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { EmptyState } from "~/components/ui/empty-state";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { useActiveWarehouse } from "~/components/inventory/use-active-warehouse";
import { BookingTypeBadge, Quantity } from "~/components/inventory/format";
import { cn } from "~/lib/utils";

function Stat({
  label,
  value,
  icon: Icon,
  tone = "default",
  href,
}: {
  label: string;
  value: number;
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
          tone === "warning" && value > 0
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : tone === "danger" && value > 0
              ? "bg-destructive/10 text-destructive"
              : "bg-muted text-muted-foreground",
        )}
      >
        <Icon />
      </span>
      <span className="font-display text-2xl font-semibold tabular-nums">
        {value}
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

export function Dashboard({ name }: { name: string }) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { warehouses, active, setActive, loading } = useActiveWarehouse();
  const { data } = api.booking.summary.useQuery(
    { warehouseId: active?.id ?? 0 },
    { enabled: active !== null },
  );

  const header = (
    <div className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {t("home.greeting", { name })}
        </h1>
        <p className="text-muted-foreground mt-1.5 text-sm">
          {t("home.description")}
        </p>
      </div>
      {warehouses.length > 0 && (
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
  );

  if (loading) {
    return (
      <>
        {header}
        <Skeleton className="h-64 w-full rounded-xl" />
      </>
    );
  }
  if (!active) {
    return (
      <>
        {header}
        <EmptyState
          icon={<IconBuildingWarehouse />}
          title={t("inventory.noWarehouses")}
          description={t("inventory.noWarehousesHint")}
          action={
            <Button asChild>
              <Link href="/dashboard/warehouses">
                {t("common.sidebar.warehouses")}
              </Link>
            </Button>
          }
        />
      </>
    );
  }

  return (
    <>
      {header}
      {!data ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : (
        <div className="flex flex-col gap-8">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat
              label={t("home.stats.inStock")}
              value={data.inStock}
              icon={IconStack2}
              href="/dashboard/stock"
            />
            <Stat
              label={t("home.stats.belowMinimum")}
              value={data.belowMinimum}
              icon={IconAlertTriangle}
              tone="warning"
              href="/dashboard/reorder"
            />
            <Stat
              label={t("home.stats.ordered")}
              value={data.ordered}
              icon={IconShoppingCart}
              href="/dashboard/reorder"
            />
            <Stat
              label={t("home.stats.negative")}
              value={data.negative}
              icon={IconAlertTriangle}
              tone="danger"
              href="/dashboard/stock"
            />
            <Stat
              label={t("home.stats.withdrawalsToday")}
              value={data.withdrawalsToday}
              icon={IconPackageExport}
            />
            <Stat
              label={t("home.stats.receiptsToday")}
              value={data.receiptsToday}
              icon={IconPackageImport}
            />
          </div>

          {!data.canBook && (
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
              {data.reorder.length === 0 ? (
                <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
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
                      <Quantity
                        value={row.quantity}
                        minQuantity={row.minQuantity}
                      />
                      <span className="text-muted-foreground text-xs tabular-nums">
                        / {row.minQuantity}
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
              {data.recent.length === 0 ? (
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
      )}
    </>
  );
}
