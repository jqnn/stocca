"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { z } from "zod";
import {
  IconExternalLink,
  IconShoppingCart,
  IconShoppingCartCheck,
  IconX,
} from "@tabler/icons-react";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import { Missing } from "~/components/states/missing";
import { LoadMore } from "~/components/states/load-more";
import { useShowMore } from "~/hooks/use-show-more";
import { NoWarehouses } from "~/components/inventory/no-warehouses";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { FormDialog } from "~/components/forms/form-dialog";
import { NumberField } from "~/components/forms/number-field";
import { Quantity, StatusPill } from "~/components/inventory/format";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { useActiveWarehouse } from "~/components/inventory/use-active-warehouse";
import { showInventoryError } from "~/components/inventory/errors";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { QUANTITY_MAX } from "~/lib/validators/limits";

type Row = RouterOutputs["stock"]["reorderList"]["rows"][number];

export function ReorderView() {
  const t = useTranslations();
  const format = useFormatter();
  const utils = api.useUtils();
  const { warehouses, active, boxQuery, none } = useActiveWarehouse();
  const [chosen, setChosen] = React.useState<number | null>(null);
  const [marking, setMarking] = React.useState<Row | null>(null);
  const warehouseId = chosen ?? active?.id ?? null;

  const list = api.stock.reorderList.useQuery(
    { warehouseId: warehouseId ?? 0 },
    {
      enabled: warehouseId !== null,
      placeholderData: (previous) => previous,
    },
  );
  const mark = api.stock.markOrdered.useMutation();
  const clear = api.stock.clearOrdered.useMutation({
    // a harmless toggle: show it right away, take it back if it fails
    onMutate: async ({ articleId, warehouseId }) => {
      const key = { warehouseId };
      await utils.stock.reorderList.cancel(key);
      const previous = utils.stock.reorderList.getData(key);
      utils.stock.reorderList.setData(key, (old) =>
        old
          ? {
              ...old,
              rows: old.rows.map((row) =>
                row.article.id === articleId
                  ? {
                      ...row,
                      orderedAt: null,
                      orderedQuantity: null,
                      orderedBy: null,
                    }
                  : row,
              ),
            }
          : old,
      );
      return { key, previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        utils.stock.reorderList.setData(context.key, context.previous);
      }
      showInventoryError(t, error);
    },
    onSettled: () => void utils.stock.reorderList.invalidate(),
  });
  const { visible, more } = useShowMore(list.data?.rows ?? []);
  const canOrder =
    list.data !== undefined &&
    hasWarehouseRole(list.data.role, WarehouseRole.STAFF);
  const warehouseName =
    warehouses.find((warehouse) => warehouse.id === warehouseId)?.name ?? "";

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("inventory.journal.article")}</TableHead>
      <TableHead className="text-right">
        {t("inventory.stock.quantity")}
      </TableHead>
      <TableHead className="text-right">
        {t("inventory.reorder.minTarget")}
      </TableHead>
      <TableHead className="text-right">
        {t("inventory.reorder.suggestion")}
      </TableHead>
      <TableHead>{t("inventory.reorder.supplier")}</TableHead>
      <TableHead>{t("common.state")}</TableHead>
      <TableHead />
    </TableRow>
  );

  return (
    <>
      <PageHeader
        title={t("common.sidebar.reorder")}
        description={t("inventory.reorder.description")}
        actions={
          <WarehouseSelect
            warehouses={warehouses}
            value={warehouseId}
            onChange={(id) => id && setChosen(id)}
          />
        }
      />

      {none ? (
        <NoWarehouses />
      ) : (
        <DataView
          query={boxQuery(list, warehouseId)}
          errorTitle={t("errors.load.reorder")}
          skeleton={
            <TableSkeleton
              head={head}
              cells={[
                { width: "w-56" },
                { width: "w-8", align: "right" },
                { width: "w-12", align: "right" },
                { width: "w-14", align: "right" },
                { width: "w-24" },
                { shape: "pill", width: "w-14" },
                { shape: "button", width: "w-44", align: "right" },
              ]}
            />
          }
          isEmpty={(data) => data.rows.length === 0}
          empty={
            <EmptyState
              tone="success"
              icon={<IconShoppingCartCheck />}
              title={t("inventory.reorder.empty")}
              description={t("inventory.reorder.emptyHint")}
            />
          }
        >
          {() => (
            <div className="flex flex-col gap-3">
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>{head}</TableHeader>
                  <TableBody>
                    {visible.map((row) => (
                      <TableRow key={row.article.id}>
                        <TableCell
                          className="max-w-72 truncate"
                          title={row.article.name}
                        >
                          <Link
                            href={`/dashboard/articles/${row.article.id}`}
                            className="font-medium hover:underline"
                          >
                            {row.article.name}
                          </Link>
                          <span className="text-muted-foreground ml-2 font-mono text-[11px]">
                            {row.article.code}
                          </span>
                          {row.article.manufacturerNumber && (
                            <div className="text-muted-foreground truncate text-xs">
                              {row.article.manufacturer}{" "}
                              {row.article.manufacturerNumber}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Quantity
                            value={row.quantity}
                            minQuantity={row.minQuantity}
                          />
                        </TableCell>
                        <TableCell className="text-muted-foreground text-right tabular-nums">
                          {format.number(row.minQuantity)}
                          {row.targetQuantity > 0 &&
                            ` / ${format.number(row.targetQuantity)}`}
                        </TableCell>
                        <TableCell className="text-right">
                          <Quantity
                            value={row.suggestion}
                            unit={row.article.unit}
                          />
                        </TableCell>
                        <TableCell
                          className="text-muted-foreground max-w-48 truncate"
                          title={row.article.supplier ?? undefined}
                        >
                          {row.article.orderUrl ? (
                            <a
                              href={row.article.orderUrl}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex max-w-full items-center gap-1 underline"
                            >
                              <span className="truncate">
                                {row.article.supplier ??
                                  t("inventory.reorder.order")}
                              </span>
                              <IconExternalLink
                                className="size-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            (row.article.supplier ?? <Missing />)
                          )}
                        </TableCell>
                        <TableCell>
                          {row.orderedAt ? (
                            <span
                              title={t("inventory.reorder.orderedBy", {
                                date: format.dateTime(row.orderedAt, {
                                  dateStyle: "medium",
                                }),
                                name:
                                  row.orderedBy?.displayName ??
                                  row.orderedBy?.userName ??
                                  t("common.unknown"),
                              })}
                            >
                              <StatusPill tone="info">
                                {row.orderedQuantity
                                  ? t("inventory.reorder.orderedCount", {
                                      quantity: row.orderedQuantity,
                                    })
                                  : t("inventory.reorder.ordered")}
                              </StatusPill>
                            </span>
                          ) : (
                            <StatusPill tone="warning">
                              {t("inventory.reorder.open")}
                            </StatusPill>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {canOrder &&
                            warehouseId !== null &&
                            (row.orderedAt ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={t("inventory.reorder.clear")}
                                title={t("inventory.reorder.clear")}
                                onClick={() =>
                                  clear.mutate({
                                    articleId: row.article.id,
                                    warehouseId,
                                  })
                                }
                              >
                                <IconX />
                              </Button>
                            ) : (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setMarking(row)}
                              >
                                <IconShoppingCart aria-hidden="true" />
                                {t("inventory.reorder.mark")}
                              </Button>
                            ))}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <LoadMore query={more} label={t("inventory.journal.loadMore")} />
            </div>
          )}
        </DataView>
      )}

      {marking && warehouseId && (
        <FormDialog
          open
          setOpen={(open) => !open && setMarking(null)}
          title={t("inventory.reorder.markTitle")}
          description={t("inventory.reorder.markDescription", {
            name: marking.article.name,
            warehouse: warehouseName,
          })}
          submitLabel={t("inventory.reorder.mark")}
          schema={z.object({
            quantity: z.number().int().min(1).max(QUANTITY_MAX).optional(),
          })}
          defaultValues={{ quantity: marking.suggestion }}
          onSubmit={async (values) => {
            await mark.mutateAsync({
              articleId: marking.article.id,
              warehouseId,
              quantity: values.quantity ?? null,
            });
            await utils.stock.reorderList.invalidate();
            setMarking(null);
          }}
        >
          {({ control }) => (
            <NumberField
              control={control}
              name="quantity"
              label={t("inventory.reorder.orderedQuantity")}
              description={t("inventory.reorder.orderedQuantityHint")}
              min={1}
              max={QUANTITY_MAX}
            />
          )}
        </FormDialog>
      )}
    </>
  );
}
