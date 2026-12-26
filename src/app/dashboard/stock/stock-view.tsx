"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import {
  IconRosetteDiscountCheck,
  IconStack2,
  IconTableOptions,
} from "@tabler/icons-react";
import { WarehouseRole } from "@prisma/client";
import { api } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { SegmentedControl } from "~/components/ui/segmented-control";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import { NoResults } from "~/components/states/no-results";
import { Missing } from "~/components/states/missing";
import { LoadMore } from "~/components/states/load-more";
import { NoWarehouses } from "~/components/inventory/no-warehouses";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import {
  Quantity,
  ReservedNote,
  StatusPill,
} from "~/components/inventory/format";
import { MatchedDevice } from "~/components/inventory/matched-device";
import { SearchInput } from "~/components/inventory/search-input";
import { CategorySelect } from "~/components/inventory/category-select";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { useDebounced } from "~/hooks/use-debounced";
import { ExportMenu } from "~/app/dashboard/stock/export-menu";

type Filter = "all" | "belowMinimum" | "negative";

export function StockView() {
  const t = useTranslations();
  const format = useFormatter();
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
  const list = api.stock.page.useInfiniteQuery(input, {
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.rows) ?? [];

  // while loading, the columns come from the warehouse filter
  const columns =
    list.data?.pages[0]?.warehouses ??
    (warehouses.data ?? []).filter(
      (warehouse) => warehouseId === null || warehouse.id === warehouseId,
    );
  const showTotal = columns.length > 1;
  const manages = warehouses.data?.some(
    (warehouse) => warehouse.role === WarehouseRole.MANAGER,
  );

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("inventory.articles.code")}</TableHead>
      <TableHead>{t("inventory.articles.name")}</TableHead>
      <TableHead>{t("inventory.articles.category")}</TableHead>
      {columns.map((warehouse) => (
        <TableHead
          key={warehouse.id}
          className="max-w-40 truncate text-right"
          title={warehouse.name}
        >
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
  );

  return (
    <>
      <PageHeader
        title={t("common.sidebar.stock")}
        description={t("inventory.stock.description")}
        actions={
          <>
            {manages && (
              <Button variant="outline" asChild>
                <Link
                  href={`/dashboard/stock/limits${warehouseId ? `?warehouse=${warehouseId}` : ""}`}
                >
                  <IconTableOptions aria-hidden="true" />
                  {t("inventory.limits.open")}
                </Link>
              </Button>
            )}
            <ExportMenu
              scope={{
                ...(warehouseId && { warehouseId: String(warehouseId) }),
                ...(categoryId && { categoryId: String(categoryId) }),
                ...(query && { search: query }),
              }}
              filter={filter}
            />
          </>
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

      <DataView
        // a failed "load more" is reported next to its button
        query={{
          ...list,
          error: list.isFetchNextPageError ? null : list.error,
        }}
        errorTitle={t("errors.load.stock")}
        skeleton={
          <TableSkeleton
            head={head}
            cells={[
              { width: "w-20" },
              { width: "w-48" },
              { width: "w-24" },
              ...columns.map(
                () => ({ width: "w-10", align: "right" }) as const,
              ),
              ...(columns.length === 1 ? [{ width: "w-24" }] : []),
              ...(showTotal
                ? [{ width: "w-16", align: "right" } as const]
                : []),
            ]}
          />
        }
        isEmpty={() => rows.length === 0}
        empty={
          query || categoryId !== null ? (
            <NoResults
              query={query}
              onClear={() => {
                setSearch("");
                setCategoryId(null);
                setFilter("all");
              }}
            />
          ) : filter !== "all" ? (
            <EmptyState
              tone="success"
              icon={<IconRosetteDiscountCheck />}
              title={t(
                filter === "negative"
                  ? "inventory.stock.noneNegative"
                  : "inventory.stock.noneBelow",
              )}
              description={t(
                filter === "negative"
                  ? "inventory.stock.noneNegativeHint"
                  : "inventory.stock.noneBelowHint",
              )}
            />
          ) : warehouses.data?.length === 0 ? (
            <NoWarehouses />
          ) : (
            <EmptyState
              icon={<IconStack2 />}
              title={t("inventory.stock.empty")}
              description={t("inventory.stock.emptyHint")}
              action={
                <Button asChild>
                  <Link href="/dashboard/articles">
                    {t("inventory.stock.openArticles")}
                  </Link>
                </Button>
              }
            />
          )
        }
      >
        {() => (
          <div className="flex flex-col gap-3">
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>{head}</TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs">
                        {row.code}
                      </TableCell>
                      <TableCell className="max-w-72 truncate" title={row.name}>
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
                        <MatchedDevice article={row} search={query} />
                      </TableCell>
                      <TableCell
                        className="text-muted-foreground max-w-48 truncate"
                        title={row.category.name}
                      >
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
                              reserved={cell?.reserved}
                            />
                            {cell?.minQuantity ? (
                              <span className="text-muted-foreground text-xs tabular-nums">
                                {" "}
                                / {format.number(cell.minQuantity)}
                              </span>
                            ) : null}
                            <ReservedNote
                              reserved={cell?.reserved}
                              className="block"
                            />
                          </TableCell>
                        );
                      })}
                      {columns.length === 1 && (
                        <TableCell
                          className="text-muted-foreground max-w-48 truncate"
                          title={
                            row.stock[columns[0]!.id]?.location ?? undefined
                          }
                        >
                          {row.stock[columns[0]!.id]?.location ?? <Missing />}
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
            <LoadMore query={list} label={t("inventory.journal.loadMore")} />
          </div>
        )}
      </DataView>
    </>
  );
}
