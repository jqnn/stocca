"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { IconLock, IconStack2 } from "@tabler/icons-react";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import { NoResults } from "~/components/states/no-results";
import { LoadMore } from "~/components/states/load-more";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { FormAlert } from "~/components/forms/form-alert";
import { Quantity, ReservedNote } from "~/components/inventory/format";
import { MatchedDevice } from "~/components/inventory/matched-device";
import { SearchInput } from "~/components/inventory/search-input";
import { CategorySelect } from "~/components/inventory/category-select";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { useActiveWarehouse } from "~/components/inventory/use-active-warehouse";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import { useDebounced } from "~/hooks/use-debounced";
import { describeError } from "~/lib/load-error";
import { isTargetValid, STOCK_SETTINGS_ROWS_MAX } from "~/lib/validators";
import { QUANTITY_MAX, VARCHAR_MAX } from "~/lib/validators/limits";
import { cn, showToast } from "~/lib/utils";

type Row = RouterOutputs["stock"]["page"]["rows"][number];
type Limits = { minQuantity: number; targetQuantity: number; location: string };
type Field = keyof Limits;
/** What is typed into one row, as text; an empty quantity is 0. */
type Draft = Record<Field, string>;
type Change = { name: string; draft: Draft };

const FIELDS = ["minQuantity", "targetQuantity", "location"] as const;

function limitsOf(row: Row, warehouseId: number): Limits {
  const cell = row.stock[warehouseId];
  return {
    minQuantity: cell?.minQuantity ?? 0,
    targetQuantity: cell?.targetQuantity ?? 0,
    location: cell?.location ?? "",
  };
}

function toDraft(limits: Limits): Draft {
  const text = (value: number) => (value === 0 ? "" : String(value));
  return {
    minQuantity: text(limits.minQuantity),
    targetQuantity: text(limits.targetQuantity),
    location: limits.location,
  };
}

function parse(draft: Draft): Limits {
  return {
    minQuantity: Number(draft.minQuantity),
    targetQuantity: Number(draft.targetQuantity),
    location: draft.location.trim(),
  };
}

/** The first field of the row that cannot be saved. */
function invalidField(limits: Limits): Field | null {
  const valid = (value: number) =>
    Number.isInteger(value) && value >= 0 && value <= QUANTITY_MAX;
  if (!valid(limits.minQuantity)) return "minQuantity";
  if (!valid(limits.targetQuantity)) return "targetQuantity";
  return isTargetValid(limits) ? null : "targetQuantity";
}

/** Minimums, targets and locations of a warehouse, edited as a table. */
export function LimitsView({
  initialWarehouseId,
}: {
  initialWarehouseId: number | null;
}) {
  const t = useTranslations();
  const utils = api.useUtils();
  const { warehouses, active, boxQuery, query } = useActiveWarehouse();
  const managed = warehouses.filter(
    (warehouse) => warehouse.role === WarehouseRole.MANAGER,
  );
  const [chosen, setChosen] = React.useState(initialWarehouseId);
  const warehouseId =
    [chosen, active?.id].find((id) =>
      managed.some((warehouse) => warehouse.id === id),
    ) ??
    managed[0]?.id ??
    null;

  const [search, setSearch] = React.useState("");
  const [categoryId, setCategoryId] = React.useState<number | null>(null);
  const searchFor = useDebounced(search.trim());
  const list = api.stock.page.useInfiniteQuery(
    {
      warehouseId: warehouseId ?? 0,
      categoryId,
      ...(searchFor && { search: searchFor }),
    },
    {
      enabled: warehouseId !== null,
      getNextPageParam: (page) => page.nextCursor,
      placeholderData: (previous) => previous,
    },
  );
  const rows = list.data?.pages.flatMap((page) => page.rows) ?? [];

  /** Changed rows by article; they stay while searching for others. */
  const [changes, setChanges] = React.useState<ReadonlyMap<number, Change>>(
    new Map(),
  );
  const [error, setError] = React.useState<string | null>(null);
  /** Warehouse to switch to once the changes may be dropped. */
  const [switchTo, setSwitchTo] = React.useState<number | null>(null);
  const update = api.stock.updateManySettings.useMutation();
  const [saving, setSaving] = React.useState(false);
  const dirty = changes.size > 0;

  // typed values are lost on reload; ask first
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const change = (row: Row, draft: Draft) => {
    const saved = limitsOf(row, warehouseId!);
    const next = parse(draft);
    const same = FIELDS.every((field) => saved[field] === next[field]);
    setError(null);
    setChanges((current) => {
      const updated = new Map(current);
      if (same) updated.delete(row.id);
      else updated.set(row.id, { name: row.name, draft });
      return updated;
    });
  };

  const discard = () => {
    setChanges(new Map());
    setError(null);
  };

  const save = async () => {
    const entries = [...changes].map(([articleId, { name, draft }]) => ({
      articleId,
      name,
      limits: parse(draft),
    }));
    const wrong = entries.filter(({ limits }) => invalidField(limits));
    if (wrong.length > 0) {
      setError(
        t("inventory.limits.invalid", {
          articles: wrong.map(({ name }) => name).join(", "),
        }),
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      for (let at = 0; at < entries.length; at += STOCK_SETTINGS_ROWS_MAX) {
        await update.mutateAsync({
          warehouseId: warehouseId!,
          rows: entries
            .slice(at, at + STOCK_SETTINGS_ROWS_MAX)
            .map(({ articleId, limits }) => ({ articleId, ...limits })),
        });
      }
      // the saved values first, so no field jumps back to the old one
      await utils.stock.page.invalidate();
      setChanges((current) => {
        const left = new Map(current);
        for (const [id, saved] of changes) {
          if (left.get(id) === saved) left.delete(id);
        }
        return left;
      });
      void utils.stock.reorderList.invalidate();
      void utils.warehouse.list.invalidate();
      void utils.article.invalidate();
      showToast(t("inventory.limits.saved", { count: entries.length }));
    } catch (reason) {
      setError(inventoryErrorMessage(t, reason) ?? describeError(t, reason));
    } finally {
      setSaving(false);
    }
  };

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("inventory.articles.name")}</TableHead>
      <TableHead className="text-right">
        {t("inventory.stock.quantity")}
      </TableHead>
      <TableHead>{t("inventory.stock.minQuantity")}</TableHead>
      <TableHead>{t("inventory.stock.targetQuantity")}</TableHead>
      <TableHead>{t("inventory.stock.location")}</TableHead>
    </TableRow>
  );

  return (
    <>
      <PageHeader
        back={{ href: "/dashboard/stock", label: t("common.sidebar.stock") }}
        title={t("inventory.limits.title")}
        description={t("inventory.limits.description")}
        actions={
          <WarehouseSelect
            warehouses={managed}
            value={warehouseId}
            onChange={(id) => {
              if (id === null || id === warehouseId) return;
              if (dirty) setSwitchTo(id);
              else setChosen(id);
            }}
          />
        }
      />

      {query.data && managed.length === 0 ? (
        <EmptyState
          icon={<IconLock />}
          title={t("inventory.limits.noManaged")}
          description={t("inventory.limits.noManagedHint")}
          action={
            <Button asChild variant="outline">
              <Link href="/dashboard/stock">{t("common.sidebar.stock")}</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={t("inventory.articles.search")}
            />
            <CategorySelect value={categoryId} onChange={setCategoryId} />
          </div>
          <DataView
            // a failed "load more" is reported next to its button
            query={boxQuery(
              {
                ...list,
                error: list.isFetchNextPageError ? null : list.error,
              },
              warehouseId,
            )}
            errorTitle={t("errors.load.stock")}
            skeleton={
              <TableSkeleton
                head={head}
                cells={[
                  { width: "w-56", sub: "w-20" },
                  { width: "w-10", align: "right" },
                  { width: "w-24" },
                  { width: "w-24" },
                  { width: "w-48" },
                ]}
              />
            }
            isEmpty={() => rows.length === 0}
            empty={
              searchFor || categoryId !== null ? (
                <NoResults
                  query={searchFor}
                  onClear={() => {
                    setSearch("");
                    setCategoryId(null);
                  }}
                />
              ) : (
                <EmptyState
                  icon={<IconStack2 />}
                  title={t("inventory.stock.empty")}
                  description={t("inventory.stock.emptyHint")}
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
                        <LimitsRow
                          key={row.id}
                          row={row}
                          search={searchFor}
                          warehouseId={warehouseId!}
                          draft={changes.get(row.id)?.draft}
                          onChange={change}
                        />
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <LoadMore
                  query={list}
                  label={t("inventory.journal.loadMore")}
                />
              </div>
            )}
          </DataView>
          {(dirty || error) && (
            <div className="bg-background/90 supports-[backdrop-filter]:bg-background/75 sticky bottom-0 z-10 -mx-4 mt-4 flex flex-wrap items-center justify-end gap-3 border-t px-4 py-3 backdrop-blur lg:-mx-8 lg:px-8">
              <div className="w-full empty:hidden">
                {error && <FormAlert message={error} />}
              </div>
              <p
                role="status"
                className="text-muted-foreground mr-auto text-sm"
              >
                {t("inventory.limits.changed", { count: changes.size })}
              </p>
              <Button variant="outline" onClick={discard} disabled={saving}>
                {t("inventory.limits.discard")}
              </Button>
              <Button
                onClick={() => void save()}
                loading={saving}
                disabled={!dirty}
              >
                {t("common.save")}
              </Button>
            </div>
          )}
        </>
      )}

      {switchTo !== null && (
        <ConfirmDialog
          open
          setOpen={() => setSwitchTo(null)}
          destructive
          title={t("inventory.limits.discardTitle")}
          description={t("inventory.limits.discardDescription", {
            count: changes.size,
          })}
          confirmLabel={t("inventory.limits.discard")}
          onConfirm={async () => {
            discard();
            setChosen(switchTo);
          }}
        />
      )}
    </>
  );
}

function LimitsRow({
  row,
  search,
  warehouseId,
  draft,
  onChange,
}: {
  row: Row;
  search: string;
  warehouseId: number;
  draft: Draft | undefined;
  onChange: (row: Row, draft: Draft) => void;
}) {
  const t = useTranslations();
  const cell = row.stock[warehouseId];
  const values = draft ?? toDraft(limitsOf(row, warehouseId));
  const wrong = draft && invalidField(parse(draft));
  const messageId = `limits-error-${row.id}`;

  const input = (field: Field, props: React.ComponentProps<typeof Input>) => (
    <Input
      {...props}
      value={values[field]}
      data-field={field}
      aria-label={t(`inventory.stock.${field}`) + ": " + row.name}
      aria-invalid={wrong === field}
      aria-describedby={wrong === field ? messageId : undefined}
      // jumping to a field must not leave it behind the header or the save bar
      className={cn("h-8 scroll-mt-20 scroll-mb-24", props.className)}
      onChange={(event) =>
        onChange(row, { ...values, [field]: event.target.value })
      }
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        // like in a spreadsheet: on to the same field of the next article
        if (event.key !== "Enter") return;
        event.preventDefault();
        const next = event.currentTarget
          .closest("tr")
          ?.nextElementSibling?.querySelector<HTMLInputElement>(
            `[data-field="${field}"]`,
          );
        next?.focus();
      }}
    />
  );
  const quantityProps = {
    type: "number",
    inputMode: "numeric",
    min: 0,
    max: QUANTITY_MAX,
    placeholder: "0",
    className: "w-24 text-right tabular-nums",
  } as const;

  return (
    <TableRow
      className={cn(
        "hover:bg-transparent",
        draft && "bg-amber-500/5 hover:bg-amber-500/5",
      )}
    >
      <TableCell className="max-w-72">
        <Link
          href={`/dashboard/articles/${row.id}`}
          className="block truncate font-medium hover:underline"
          title={row.name}
        >
          {row.name}
        </Link>
        <span className="text-muted-foreground font-mono text-xs">
          {row.code}
        </span>
        <MatchedDevice article={row} search={search} />
      </TableCell>
      <TableCell className="text-right">
        <Quantity
          value={cell?.quantity ?? 0}
          unit={row.unit}
          minQuantity={cell?.minQuantity}
          reserved={cell?.reserved}
        />
        <ReservedNote reserved={cell?.reserved} className="block" />
      </TableCell>
      <TableCell>{input("minQuantity", quantityProps)}</TableCell>
      <TableCell>
        {input("targetQuantity", quantityProps)}
        {wrong && (
          // as wide as the field, so the columns do not jump while typing
          <p
            id={messageId}
            className="text-destructive mt-1 w-24 text-xs whitespace-normal"
          >
            {t(
              isTargetValid(parse(draft))
                ? "inventory.limits.notANumber"
                : "inventory.limits.targetTooLow",
            )}
          </p>
        )}
      </TableCell>
      <TableCell>
        {input("location", {
          maxLength: VARCHAR_MAX,
          placeholder: t("inventory.stock.locationPlaceholder"),
          className: "min-w-44",
        })}
      </TableCell>
    </TableRow>
  );
}
