"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { IconDownload, IconStack2 } from "@tabler/icons-react";
import { api } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { SegmentedControl } from "~/components/ui/segmented-control";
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
import { Quantity, StatusPill } from "~/components/inventory/format";
import { SearchInput } from "~/components/inventory/search-input";
import { CategorySelect } from "~/components/inventory/category-select";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { useDebounced } from "~/hooks/use-debounced";

type Filter = "all" | "belowMinimum" | "negative";

export function StockView() {
  const t = useTranslations();
  const warehouses = api.warehouse.list.useQuery({});
  const [warehouseId, setWarehouseId] = React.useState<number | null>(null);
  const [search, setSearch] = React.useState("");
  const [categoryId, setCategoryId] = React.useState<number | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");
  const query = useDebounced(search.trim());

  const input = {
    warehouseId,
    categoryId,
    filter,
    ...(query && { search: query }),
  };
  const { data, status } = api.stock.list.useQuery(input, {
    placeholderData: (previous) => previous,
  });

  const exportUrl = `/api/export/stock?${new URLSearchParams({
    ...(warehouseId && { warehouseId: String(warehouseId) }),
    ...(categoryId && { categoryId: String(categoryId) }),
    ...(query && { search: query }),
    filter,
  }).toString()}`;

  const columns = data?.warehouses ?? [];
  const showTotal = columns.length > 1;

  return (
    <>
      <PageHeader
        title={t("common.sidebar.stock")}
        description={t("inventory.stock.description")}
        actions={
          <Button variant="outline" asChild>
            <a href={exportUrl} download>
              <IconDownload aria-hidden="true" />
              {t("inventory.stock.export")}
            </a>
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        <WarehouseSelect
          warehouses={warehouses.data ?? []}
          value={warehouseId}
          onChange={setWarehouseId}
          all
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t("inventory.articles.search")}
        />
        <CategorySelect value={categoryId} onChange={setCategoryId} />
        <SegmentedControl
          label={t("inventory.stock.filter")}
          value={filter}
          onValueChange={setFilter}
          className="self-start lg:ml-auto"
          options={[
            { value: "all", label: t("inventory.stock.filterAll") },
            { value: "belowMinimum", label: t("inventory.stock.filterBelow") },
            { value: "negative", label: t("inventory.stock.filterNegative") },
          ]}
        />
      </div>

      {status === "pending" ? (
        <ListSkeleton />
      ) : !data || data.rows.length === 0 ? (
        <EmptyState icon={<IconStack2 />} title={t("inventory.stock.empty")} />
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("inventory.articles.code")}</TableHead>
                <TableHead>{t("inventory.articles.name")}</TableHead>
                <TableHead>{t("inventory.articles.category")}</TableHead>
                {columns.map((warehouse) => (
                  <TableHead key={warehouse.id} className="text-right">
                    {warehouse.name}
                  </TableHead>
                ))}
                {columns.length === 1 && (
                  <TableHead>{t("inventory.stock.location")}</TableHead>
                )}
                {showTotal && (
                  <TableHead className="text-right">
                    {t("inventory.stock.total")}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-mono text-xs">
                    {row.code}
                  </TableCell>
                  <TableCell className="max-w-72 truncate">
                    <Link
                      href={`/dashboard/articles/${row.id}`}
                      className="font-medium hover:underline"
                    >
                      {row.name}
                    </Link>
                    {!row.active && (
                      <span className="ml-2">
                        <StatusPill tone="muted">
                          {t("inventory.articles.inactive")}
                        </StatusPill>
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {row.category.name}
                  </TableCell>
                  {columns.map((warehouse) => {
                    const cell = row.stock[warehouse.id];
                    return (
                      <TableCell
                        key={warehouse.id}
                        className="text-right"
                        title={cell?.location ?? undefined}
                      >
                        <Quantity
                          value={cell?.quantity ?? 0}
                          minQuantity={cell?.minQuantity ?? 0}
                        />
                        {cell?.minQuantity ? (
                          <span className="text-muted-foreground text-xs tabular-nums">
                            {" "}
                            / {cell.minQuantity}
                          </span>
                        ) : null}
                      </TableCell>
                    );
                  })}
                  {columns.length === 1 && (
                    <TableCell className="text-muted-foreground">
                      {row.stock[columns[0]!.id]?.location}
                    </TableCell>
                  )}
                  {showTotal && (
                    <TableCell className="text-right">
                      <Quantity value={row.total} unit={row.unit} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
