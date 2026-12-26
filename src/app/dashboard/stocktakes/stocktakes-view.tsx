"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { z } from "zod";
import { IconClipboardList, IconPlus } from "@tabler/icons-react";
import { WarehouseRole, type StocktakeStatus } from "@prisma/client";
import { api } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import { Missing } from "~/components/states/missing";
import { NoWarehouses } from "~/components/inventory/no-warehouses";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { FormDialog, FormSubmitError } from "~/components/forms/form-dialog";
import { SwitchField } from "~/components/forms/switch-field";
import { TextField } from "~/components/forms/text-field";
import { StatusPill } from "~/components/inventory/format";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { useActiveWarehouse } from "~/components/inventory/use-active-warehouse";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import { COMMENT_MAX } from "~/lib/validators/limits";

export function StocktakeStatusPill({ status }: { status: StocktakeStatus }) {
  const t = useTranslations("inventory.stocktake.status");
  return (
    <StatusPill
      tone={
        status === "OPEN"
          ? "warning"
          : status === "COMPLETED"
            ? "info"
            : "muted"
      }
    >
      {t(status)}
    </StatusPill>
  );
}

export function StocktakesView() {
  const t = useTranslations();
  const format = useFormatter();
  const router = useRouter();
  const { warehouses, active, boxQuery, none } = useActiveWarehouse();
  const [chosen, setChosen] = React.useState<number | null>(null);
  const [startOpen, setStartOpen] = React.useState(false);
  const warehouseId = chosen ?? active?.id ?? null;
  const start = api.stocktake.start.useMutation();

  const list = api.stocktake.list.useQuery(
    { warehouseId: warehouseId ?? 0 },
    {
      enabled: warehouseId !== null,
      placeholderData: (previous) => previous,
    },
  );
  // the rows of the previous warehouse must not decide what to do in this one
  const current = list.isPlaceholderData ? undefined : list.data;
  const open = current?.rows.find((row) => row.status === "OPEN");
  const canStart = current?.role === WarehouseRole.MANAGER && !open;

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("inventory.stocktake.started")}</TableHead>
      <TableHead>{t("common.state")}</TableHead>
      <TableHead>{t("inventory.stocktake.note")}</TableHead>
      <TableHead className="text-right">
        {t("inventory.stocktake.countedArticles")}
      </TableHead>
      <TableHead className="text-right">
        {t("inventory.stocktake.adjustments")}
      </TableHead>
      <TableHead>{t("inventory.stocktake.closed")}</TableHead>
    </TableRow>
  );

  return (
    <>
      <PageHeader
        title={t("common.sidebar.stocktakes")}
        description={t("inventory.stocktake.description")}
        actions={
          <>
            <WarehouseSelect
              warehouses={warehouses}
              value={warehouseId}
              onChange={(id) => id && setChosen(id)}
            />
            {canStart && (
              <Button onClick={() => setStartOpen(true)}>
                <IconPlus aria-hidden="true" />
                {t("inventory.stocktake.start")}
              </Button>
            )}
          </>
        }
      />

      {open && (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center">
          <IconClipboardList
            className="size-6 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <p className="flex-1 text-sm">
            {t("inventory.stocktake.running", {
              count: open._count.items,
            })}
          </p>
          <Button asChild>
            <Link href={`/dashboard/stocktakes/${open.id}`}>
              {t("inventory.stocktake.continue")}
            </Link>
          </Button>
        </div>
      )}

      {none ? (
        <NoWarehouses />
      ) : (
        <DataView
          query={boxQuery(list, warehouseId)}
          errorTitle={t("errors.load.stocktakes")}
          skeleton={
            <TableSkeleton
              head={head}
              cells={[
                { width: "w-32", sub: "w-20" },
                { shape: "pill", width: "w-20" },
                { width: "w-36" },
                { width: "w-6", align: "right" },
                { width: "w-6", align: "right" },
                { width: "w-40" },
              ]}
            />
          }
          isEmpty={(data) => data.rows.length === 0}
          empty={
            <EmptyState
              icon={<IconClipboardList />}
              title={t("inventory.stocktake.empty")}
              description={t(
                canStart
                  ? "inventory.stocktake.emptyHint"
                  : "inventory.stocktake.emptyAsk",
              )}
              action={
                canStart && (
                  <Button onClick={() => setStartOpen(true)}>
                    <IconPlus aria-hidden="true" />
                    {t("inventory.stocktake.start")}
                  </Button>
                )
              }
            />
          }
        >
          {(data) => (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>{head}</TableHeader>
                <TableBody>
                  {data.rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <Link
                          href={`/dashboard/stocktakes/${row.id}`}
                          className="font-medium hover:underline"
                        >
                          {format.dateTime(row.createdAt, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </Link>
                        <div className="text-muted-foreground text-xs">
                          {row.createdBy?.displayName ??
                            row.createdBy?.userName}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StocktakeStatusPill status={row.status} />
                      </TableCell>
                      <TableCell
                        className="text-muted-foreground max-w-64 truncate"
                        title={row.comment ?? undefined}
                      >
                        {row.comment ?? <Missing />}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row._count.items}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.status === "COMPLETED" ? (
                          row._count.bookings
                        ) : (
                          <Missing />
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground max-w-72 truncate text-xs">
                        {row.closedAt ? (
                          `${format.dateTime(row.closedAt, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })} · ${row.closedBy?.displayName ?? row.closedBy?.userName ?? t("common.unknown")}`
                        ) : (
                          <Missing />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DataView>
      )}

      {startOpen && warehouseId && (
        <FormDialog
          open
          setOpen={setStartOpen}
          title={t("inventory.stocktake.startTitle")}
          description={t("inventory.stocktake.startDescription", {
            warehouse:
              warehouses.find((warehouse) => warehouse.id === warehouseId)
                ?.name ?? "",
          })}
          submitLabel={t("inventory.stocktake.start")}
          schema={z.object({
            comment: z.string().trim().max(COMMENT_MAX),
            blind: z.boolean(),
          })}
          defaultValues={{ comment: "", blind: false }}
          onSubmit={async (values) => {
            const created = await start
              .mutateAsync({
                warehouseId,
                comment: values.comment || null,
                blind: values.blind,
              })
              .catch((error: unknown) => {
                const message = inventoryErrorMessage(t, error);
                if (message) throw new FormSubmitError(message);
                throw error;
              });
            router.push(`/dashboard/stocktakes/${created.id}`);
          }}
        >
          {({ control }) => (
            <>
              <TextField
                control={control}
                name="comment"
                label={t("inventory.stocktake.note")}
                placeholder={t("inventory.stocktake.notePlaceholder")}
                maxLength={COMMENT_MAX}
              />
              <SwitchField
                control={control}
                name="blind"
                label={t("inventory.stocktake.blind")}
                description={t("inventory.stocktake.blindHint")}
              />
            </>
          )}
        </FormDialog>
      )}
    </>
  );
}
