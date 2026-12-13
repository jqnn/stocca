"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconBuildingWarehouse,
  IconChevronRight,
  IconPlus,
} from "@tabler/icons-react";
import { api } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { Label } from "~/components/ui/label";
import { EmptyState } from "~/components/ui/empty-state";
import { ListSkeleton } from "~/components/list-toolbar";
import { StatusPill } from "~/components/inventory/format";
import { beautifyWarehouseRole } from "~/lib/utils";
import { WarehouseFormDialog } from "~/app/dashboard/warehouses/warehouse-form-dialog";

export function WarehousesView() {
  const t = useTranslations();
  const router = useRouter();
  const utils = api.useUtils();
  const [includeArchived, setIncludeArchived] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const { data, status } = api.warehouse.list.useQuery(
    { includeArchived },
    { placeholderData: (previous) => previous },
  );
  const { data: canCreate } = api.warehouse.canCreate.useQuery();

  return (
    <>
      <PageHeader
        title={t("common.sidebar.warehouses")}
        description={t("inventory.warehouses.description")}
        actions={
          canCreate && (
            <Button onClick={() => setCreateOpen(true)}>
              <IconPlus aria-hidden="true" />
              {t("inventory.warehouses.new")}
            </Button>
          )
        }
      />
      <div className="mb-4 flex justify-end">
        <Label className="gap-2 text-sm font-normal">
          <Switch
            checked={includeArchived}
            onCheckedChange={setIncludeArchived}
          />
          {t("inventory.warehouses.showArchived")}
        </Label>
      </div>

      {status === "pending" ? (
        <ListSkeleton />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon={<IconBuildingWarehouse />}
          title={t("inventory.noWarehouses")}
          description={t("inventory.noWarehousesHint")}
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {data.map((warehouse) => (
            <li key={warehouse.id}>
              <Link
                href={`/dashboard/warehouses/${warehouse.id}`}
                className="hover:bg-muted/40 focus-visible:ring-ring/50 flex items-center gap-4 px-4 py-3 outline-none focus-visible:ring-[3px]"
              >
                <span
                  aria-hidden="true"
                  className="bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-lg"
                >
                  <IconBuildingWarehouse className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {warehouse.name}
                    {warehouse.archived && (
                      <StatusPill tone="muted">
                        {t("inventory.warehouses.archived")}
                      </StatusPill>
                    )}
                  </span>
                  <span className="text-muted-foreground block truncate text-sm">
                    {warehouse.description ??
                      t("inventory.warehouses.articlesInStock", {
                        count: warehouse.articlesInStock,
                      })}
                  </span>
                </span>
                {warehouse.belowMinimum > 0 && (
                  <span className="hidden items-center gap-1 text-sm text-amber-700 sm:inline-flex dark:text-amber-400">
                    <IconAlertTriangle className="size-4" aria-hidden="true" />
                    {t("inventory.warehouses.belowMinimum", {
                      count: warehouse.belowMinimum,
                    })}
                  </span>
                )}
                <StatusPill
                  tone={warehouse.role === "READER" ? "muted" : "info"}
                >
                  {beautifyWarehouseRole(t, warehouse.role)}
                </StatusPill>
                <IconChevronRight
                  className="text-muted-foreground size-4"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {createOpen && (
        <WarehouseFormDialog
          open={createOpen}
          setOpen={setCreateOpen}
          onSaved={(warehouse) => {
            void utils.warehouse.invalidate();
            router.push(`/dashboard/warehouses/${warehouse.id}`);
          }}
        />
      )}
    </>
  );
}
