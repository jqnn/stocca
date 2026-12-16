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
import { ListSkeleton } from "~/components/list-toolbar";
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
  const { warehouses, active } = useActiveWarehouse();
  const [chosen, setChosen] = React.useState<number | null>(null);
  const [marking, setMarking] = React.useState<Row | null>(null);
  const warehouseId = chosen ?? active?.id ?? null;

  const { data, status } = api.stock.reorderList.useQuery(
    { warehouseId: warehouseId ?? 0 },
    { enabled: warehouseId !== null },
  );
  const mark = api.stock.markOrdered.useMutation();
  const clear = api.stock.clearOrdered.useMutation({
    onSuccess: () => void utils.stock.reorderList.invalidate(),
    onError: (error) => showInventoryError(t, error),
  });
  const canOrder =
    data !== undefined && hasWarehouseRole(data.role, WarehouseRole.STAFF);
  const warehouseName =
    warehouses.find((warehouse) => warehouse.id === warehouseId)?.name ?? "";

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

      {warehouseId === null || status === "pending" ? (
        <ListSkeleton />
      ) : !data || data.rows.length === 0 ? (
        <EmptyState
          icon={<IconShoppingCartCheck />}
          title={t("inventory.reorder.empty")}
          description={t("inventory.reorder.emptyHint")}
        />
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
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
            </TableHeader>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={row.article.id}>
                  <TableCell className="max-w-72 truncate">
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
                      <div className="text-muted-foreground text-xs">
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
                    {row.minQuantity}
                    {row.targetQuantity > 0 && ` / ${row.targetQuantity}`}
                  </TableCell>
                  <TableCell className="text-right">
                    <Quantity value={row.suggestion} unit={row.article.unit} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {row.article.orderUrl ? (
                      <a
                        href={row.article.orderUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 underline"
                      >
                        {row.article.supplier ?? t("inventory.reorder.order")}
                        <IconExternalLink
                          className="size-3.5"
                          aria-hidden="true"
                        />
                      </a>
                    ) : (
                      row.article.supplier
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
