"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { z } from "zod";
import { toast } from "sonner";
import {
  IconAlertTriangle,
  IconBarcode,
  IconCheck,
  IconDownload,
  IconEdit,
  IconEyeOff,
  IconFileTypePdf,
  IconMinus,
  IconPlus,
  IconPrinter,
  IconRefresh,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { WarehouseRole, type Unit } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { useSession } from "~/context/SessionProvider";
import type { SessionUser } from "~/server/auth/session";
import { EntityTitle, PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { Missing } from "~/components/states/missing";
import { LoadMore } from "~/components/states/load-more";
import { useShowMore } from "~/hooks/use-show-more";
import { DetailView } from "~/components/states/detail-view";
import { EmptyState } from "~/components/ui/empty-state";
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
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { CompactNumber, Quantity } from "~/components/inventory/format";
import { JournalList } from "~/components/inventory/journal-list";
import { ScanInput } from "~/components/inventory/scan-input";
import {
  inventoryErrorMessage,
  showInventoryError,
} from "~/components/inventory/errors";
import { describeError } from "~/lib/load-error";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { COMMENT_MAX, QUANTITY_MAX } from "~/lib/validators/limits";
import { cn } from "~/lib/utils";
import { StocktakeStatusPill } from "~/app/dashboard/stocktakes/stocktakes-view";

type Stocktake = RouterOutputs["stocktake"]["get"];

type Pending = {
  article: {
    id: number;
    code: string;
    name: string;
    unit: Unit;
    active: boolean;
  };
  location: string | null;
  /** Stock according to the system right now; null while counting blind. */
  systemQuantity: number | null;
  counted: number;
  /** Opened by hand (not by a scan): focus the quantity for typing. */
  manual?: boolean;
};

export function StocktakeDetail({ id }: { id: number }) {
  const t = useTranslations();
  const query = api.stocktake.get.useQuery({ id });

  return (
    <DetailView
      query={query}
      back={{
        href: "/dashboard/stocktakes",
        label: t("common.sidebar.stocktakes"),
      }}
      errorTitle={t("errors.load.stocktake")}
    >
      {(data) => <LoadedStocktake data={data} />}
    </DetailView>
  );
}

/** The stocktake after `entry` was counted, as the server would return it. */
function withCount(
  stocktake: Stocktake,
  entry: Pending,
  saved: RouterOutputs["stocktake"]["count"],
  user: SessionUser | null,
): Stocktake {
  const { id, code, name, unit, active } = entry.article;
  return {
    ...stocktake,
    items: [
      {
        article: { id, code, name, unit, active },
        counted: saved.counted,
        stockAtCount: saved.stockAtCount,
        currentStock: saved.stockAtCount,
        difference:
          saved.stockAtCount === null
            ? null
            : saved.counted - saved.stockAtCount,
        location: entry.location,
        updatedAt: new Date(),
        countedBy: user && {
          id: Number(user.id),
          userName: user.userName,
          displayName: user.displayName,
        },
      },
      // the last count comes first
      ...stocktake.items.filter((item) => item.article.id !== id),
    ],
    uncounted: stocktake.uncounted.filter((row) => row.article.id !== id),
  };
}

function LoadedStocktake({ data }: { data: Stocktake }) {
  const { id } = data;
  const t = useTranslations();
  const format = useFormatter();
  const utils = api.useUtils();
  const { data: session } = useSession();
  const countMutation = api.stocktake.count.useMutation();
  const removeMutation = api.stocktake.removeItem.useMutation();
  const cancelMutation = api.stocktake.cancel.useMutation();

  const [pending, setPendingState] = React.useState<Pending | null>(null);
  /** A code that was not found, or (`error`) could not be looked up. */
  const [problem, setProblem] = React.useState<{
    code: string;
    error?: string;
  } | null>(null);
  const [completeOpen, setCompleteOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  /** A manager looks at the system stock of a blind stocktake. */
  const [revealed, setRevealed] = React.useState(false);
  const pendingRef = React.useRef<Pending | null>(null);
  const queue = React.useRef<Promise<void>>(Promise.resolve());
  const scanRef = React.useRef<HTMLInputElement>(null);
  const dataRef = React.useRef<Stocktake>(data);
  dataRef.current = data;

  const setPending = React.useCallback((next: Pending | null) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  const reload = React.useCallback(
    () => utils.stocktake.get.invalidate({ id }),
    [utils, id],
  );

  /**
   * Shows a saved count right away. The stocktake is large, so the next scan
   * must not wait for it; it is still loaded again to get the counts of others.
   */
  const showCount = React.useCallback(
    async (entry: Pending, saved: RouterOutputs["stocktake"]["count"]) => {
      // an answer from before this count would take it back
      await utils.stocktake.get.cancel({ id });
      utils.stocktake.get.setData({ id }, (old) =>
        old ? withCount(old, entry, saved, session?.user ?? null) : old,
      );
      void reload();
    },
    [id, reload, session, utils],
  );

  /** Saves the pending count; false if that failed. */
  const save = React.useCallback(
    async (entry: Pending) => {
      try {
        const saved = await countMutation.mutateAsync({
          stocktakeId: id,
          articleId: entry.article.id,
          mode: "set",
          quantity: entry.counted,
        });
        await showCount(entry, saved);
        setPending(null);
        toast.success(
          t("inventory.stocktake.saved", {
            quantity: entry.counted,
            name: entry.article.name,
          }),
        );
        return true;
      } catch (error) {
        showInventoryError(t, error);
        return false;
      }
    },
    [countMutation, id, setPending, showCount, t],
  );

  const process = React.useCallback(
    async (raw: string) => {
      const code = raw.trim();
      const current = pendingRef.current;
      const stocktake = dataRef.current;
      if (!code) {
        if (current) await save(current);
        return;
      }
      if (current?.article.code.toLowerCase() === code.toLowerCase()) {
        setPending({
          ...current,
          counted: Math.min(current.counted + 1, QUANTITY_MAX),
        });
        return;
      }
      // looked up while the previous count is being saved
      const lookup = utils.article.byCode.fetch(
        { code, warehouseId: stocktake.warehouseId },
        { staleTime: 0 },
      );
      // handled below, unless saving fails first
      lookup.catch(() => undefined);
      if (current && !(await save(current))) return;
      setProblem(null);
      let article: RouterOutputs["article"]["byCode"];
      try {
        article = await lookup;
      } catch (error) {
        setProblem({
          code,
          error: inventoryErrorMessage(t, error) ?? describeError(t, error),
        });
        return;
      }
      if (!article) {
        setProblem({ code });
        return;
      }
      // counted before (e.g. found in a second place): count on from there
      const earlier = dataRef.current.items.find(
        (item) => item.article.id === article.id,
      );
      setPending({
        article,
        location: article.stock?.location ?? null,
        systemQuantity: stocktake.blind ? null : (article.stock?.quantity ?? 0),
        counted: (earlier?.counted ?? 0) + 1,
      });
    },
    [save, setPending, t, utils],
  );

  const handleCode = React.useCallback(
    (code: string) => {
      queue.current = queue.current
        .then(() => process(code))
        .catch(() => undefined);
    },
    [process],
  );

  React.useEffect(() => {
    if (!pending) scanRef.current?.focus();
  }, [pending]);

  const open = data.status === "OPEN";
  const staff = hasWarehouseRole(data.role, WarehouseRole.STAFF);
  const manager = data.role === WarehouseRole.MANAGER;
  const blind = open && data.blind;
  const showSystem = !blind || (manager && revealed);
  const differences = data.items.filter((item) => item.difference !== 0);
  const counted = useShowMore(data.items);
  const uncounted = useShowMore(data.uncounted);

  const tiles = [
    {
      label: t("inventory.stocktake.countedArticles"),
      value: data.items.length,
    },
  ];
  if (showSystem) {
    tiles.push({
      label: t("inventory.stocktake.withDifference"),
      value: differences.length,
    });
  }
  if (open) {
    // only known while counting: afterwards the stock has moved on
    tiles.push({
      label: t("inventory.stocktake.notCounted"),
      value: data.uncounted.length,
    });
  }

  return (
    <>
      <PageHeader
        back={{
          href: "/dashboard/stocktakes",
          label: t("common.sidebar.stocktakes"),
        }}
        title={
          <EntityTitle
            name={t("inventory.stocktake.title", {
              warehouse: data.warehouse.name,
            })}
          >
            <StocktakeStatusPill status={data.status} />
          </EntityTitle>
        }
        description={
          data.comment ??
          t("inventory.stocktake.startedBy", {
            date: format.dateTime(data.createdAt, {
              dateStyle: "medium",
              timeStyle: "short",
            }),
            name:
              data.createdBy?.displayName ??
              data.createdBy?.userName ??
              t("common.unknown"),
          })
        }
        actions={
          <>
            {open && manager && (
              <Button onClick={() => setCompleteOpen(true)}>
                <IconCheck aria-hidden="true" />
                {t("inventory.stocktake.complete")}
              </Button>
            )}
            {open && staff && data.uncounted.length > 0 && (
              <Button variant="outline" asChild>
                <a
                  href={`/api/export/stocktakes/${id}?format=list`}
                  target="_blank"
                  rel="noopener"
                >
                  <IconPrinter aria-hidden="true" />
                  {t("inventory.stocktake.printList")}
                </a>
              </Button>
            )}
            {open && manager && (
              <Button variant="ghost" onClick={() => setCancelOpen(true)}>
                <IconX aria-hidden="true" />
                {t("inventory.stocktake.cancel")}
              </Button>
            )}
            {data.status === "COMPLETED" && (
              <>
                <Button variant="outline" asChild>
                  <a
                    href={`/api/export/stocktakes/${id}?format=pdf`}
                    target="_blank"
                    rel="noopener"
                  >
                    <IconFileTypePdf aria-hidden="true" />
                    {t("inventory.stocktake.protocol")}
                  </a>
                </Button>
                <Button variant="outline" asChild>
                  <a href={`/api/export/stocktakes/${id}?format=csv`} download>
                    <IconDownload aria-hidden="true" />
                    CSV
                  </a>
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="flex flex-col gap-6">
        {blind && (
          <div className="bg-muted/50 flex flex-col gap-3 rounded-xl border p-4 text-sm sm:flex-row sm:items-center">
            <IconEyeOff
              className="text-muted-foreground size-5 shrink-0"
              aria-hidden="true"
            />
            <p className="flex-1">{t("inventory.stocktake.blindActive")}</p>
            {manager && (
              <Label className="gap-2 font-normal">
                <Switch checked={revealed} onCheckedChange={setRevealed} />
                {t("inventory.stocktake.reveal")}
              </Label>
            )}
          </div>
        )}
        {open && staff && (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
            <ScanInput ref={scanRef} onCode={handleCode} />
            {problem && (
              <div
                role="alert"
                className="border-destructive/40 bg-destructive/5 flex items-center gap-3 rounded-xl border p-4"
              >
                <IconAlertTriangle
                  className="text-destructive size-6 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {t(
                      problem.error
                        ? "inventory.scan.lookupFailed"
                        : "inventory.scan.unknown",
                    )}
                  </p>
                  {problem.error && (
                    <p className="text-muted-foreground text-sm">
                      {problem.error}
                    </p>
                  )}
                  <p className="text-muted-foreground font-mono text-sm break-all">
                    {problem.code}
                  </p>
                </div>
                {problem.error && (
                  <Button
                    variant="outline"
                    onClick={() => handleCode(problem.code)}
                  >
                    <IconRefresh aria-hidden="true" />
                    {t("errors.retry")}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("common.close")}
                  onClick={() => setProblem(null)}
                >
                  <IconX />
                </Button>
              </div>
            )}
            {pending ? (
              <CountCard
                pending={pending}
                busy={countMutation.isPending}
                onChange={setPending}
                onSave={() => handleCode("")}
                onDiscard={() => setPending(null)}
              />
            ) : (
              <p className="text-muted-foreground text-center text-sm">
                {t("inventory.stocktake.scanHint")}
              </p>
            )}
          </div>
        )}

        <dl
          className={cn(
            "grid gap-3",
            tiles.length === 3 ? "grid-cols-3" : "grid-cols-2",
          )}
        >
          {tiles.map(({ label, value }) => (
            <div key={label} className="rounded-xl border p-3">
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="font-display text-2xl font-semibold tabular-nums">
                <CompactNumber value={value} />
              </dd>
            </div>
          ))}
        </dl>

        <section className="flex flex-col gap-3" aria-labelledby="counted">
          <h2 id="counted" className="font-display text-lg font-semibold">
            {t("inventory.stocktake.counted")}
          </h2>
          {data.items.length === 0 ? (
            <EmptyState
              icon={<IconBarcode />}
              title={t("inventory.stocktake.nothingCounted")}
            />
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t("inventory.journal.article")}</TableHead>
                    <TableHead>{t("inventory.stock.location")}</TableHead>
                    {showSystem && (
                      <TableHead className="text-right">
                        {t("inventory.stocktake.expected")}
                      </TableHead>
                    )}
                    <TableHead className="text-right">
                      {t("inventory.stocktake.countedQuantity")}
                    </TableHead>
                    {showSystem && (
                      <TableHead className="text-right">
                        {t("inventory.stocktake.difference")}
                      </TableHead>
                    )}
                    <TableHead>{t("common.user")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {counted.visible.map((item) => (
                    <TableRow key={item.article.id}>
                      <TableCell
                        className="max-w-64 truncate"
                        title={item.article.name}
                      >
                        <Link
                          href={`/dashboard/articles/${item.article.id}`}
                          className="font-medium hover:underline"
                        >
                          {item.article.name}
                        </Link>
                        <span className="text-muted-foreground ml-1.5 font-mono text-[11px]">
                          {item.article.code}
                        </span>
                      </TableCell>
                      <TableCell
                        className="text-muted-foreground max-w-40 truncate"
                        title={item.location ?? undefined}
                      >
                        {item.location ?? <Missing />}
                      </TableCell>
                      {showSystem && (
                        <TableCell className="text-right tabular-nums">
                          {format.number(item.stockAtCount ?? 0)}
                        </TableCell>
                      )}
                      <TableCell className="text-right font-medium tabular-nums">
                        {format.number(item.counted)}
                      </TableCell>
                      {showSystem && (
                        <TableCell className="text-right">
                          {item.difference ? (
                            <Quantity value={item.difference} signed />
                          ) : (
                            <span className="text-muted-foreground">±0</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell className="text-muted-foreground max-w-40 truncate text-xs">
                        {item.countedBy?.displayName ??
                          item.countedBy?.userName ??
                          t("common.unknown")}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {open && staff && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t("common.edit")}
                              title={t("common.edit")}
                              onClick={() =>
                                setPending({
                                  article: item.article,
                                  location: item.location,
                                  systemQuantity: data.blind
                                    ? null
                                    : item.currentStock,
                                  counted: item.counted,
                                  manual: true,
                                })
                              }
                            >
                              <IconEdit />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t("inventory.stocktake.remove")}
                              title={t("inventory.stocktake.remove")}
                              loading={
                                removeMutation.isPending &&
                                removeMutation.variables.articleId ===
                                  item.article.id
                              }
                              onClick={() =>
                                removeMutation
                                  .mutateAsync({
                                    stocktakeId: id,
                                    articleId: item.article.id,
                                  })
                                  .then(reload)
                                  .catch((error: unknown) =>
                                    showInventoryError(t, error),
                                  )
                              }
                            >
                              <IconTrash />
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <LoadMore
            query={counted.more}
            label={t("inventory.journal.loadMore")}
          />
        </section>

        {open && data.uncounted.length > 0 && (
          <section className="flex flex-col gap-3" aria-labelledby="uncounted">
            <div>
              <h2 id="uncounted" className="font-display text-lg font-semibold">
                {t("inventory.stocktake.notCounted")}
              </h2>
              <p className="text-muted-foreground text-sm">
                {t("inventory.stocktake.notCountedHint")}
              </p>
            </div>
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t("inventory.journal.article")}</TableHead>
                    {showSystem && (
                      <TableHead className="text-right">
                        {t("inventory.stocktake.expected")}
                      </TableHead>
                    )}
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {uncounted.visible.map((row, index) => (
                    <React.Fragment key={row.article.id}>
                      {(index === 0 ||
                        uncounted.visible[index - 1]?.location !==
                          row.location) && (
                        <TableRow className="bg-muted/50 hover:bg-muted/50">
                          <TableHead
                            scope="colgroup"
                            colSpan={showSystem ? 3 : 2}
                            className="h-8 text-xs"
                          >
                            {row.location ??
                              t("inventory.stocktake.noLocation")}
                          </TableHead>
                        </TableRow>
                      )}
                      <TableRow>
                        <TableCell
                          className="max-w-64 truncate"
                          title={row.article.name}
                        >
                          {row.article.name}
                          <span className="text-muted-foreground ml-1.5 font-mono text-[11px]">
                            {row.article.code}
                          </span>
                        </TableCell>
                        {showSystem && (
                          <TableCell className="text-right">
                            <Quantity
                              value={row.quantity ?? 0}
                              unit={row.article.unit}
                            />
                          </TableCell>
                        )}
                        <TableCell className="text-right">
                          {staff && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setPending({
                                  article: row.article,
                                  location: row.location,
                                  systemQuantity: data.blind
                                    ? null
                                    : row.quantity,
                                  // a suggestion would give the stock away
                                  counted: data.blind
                                    ? 0
                                    : Math.max(row.quantity ?? 0, 0),
                                  manual: true,
                                })
                              }
                            >
                              {t("inventory.stocktake.count")}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    </React.Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>
            <LoadMore
              query={uncounted.more}
              label={t("inventory.journal.loadMore")}
            />
          </section>
        )}

        {data.status === "COMPLETED" && (
          <section className="flex flex-col gap-3" aria-labelledby="booked">
            <h2 id="booked" className="font-display text-lg font-semibold">
              {t("inventory.stocktake.booked")}
            </h2>
            <JournalList filter={{ stocktakeId: id }} showWarehouse={false} />
          </section>
        )}
      </div>

      {completeOpen && (
        <CompleteDialog
          stocktake={data}
          differences={differences.length}
          setOpen={setCompleteOpen}
          onDone={() => {
            void reload();
            void utils.stocktake.list.invalidate();
            void utils.booking.invalidate();
          }}
        />
      )}
      {cancelOpen && (
        <ConfirmDialog
          open
          setOpen={setCancelOpen}
          destructive
          title={t("inventory.stocktake.cancelTitle")}
          description={t("inventory.stocktake.cancelDescription")}
          confirmLabel={t("inventory.stocktake.cancel")}
          onConfirm={async () => {
            await cancelMutation.mutateAsync({ id });
            await reload();
            void utils.stocktake.list.invalidate();
          }}
        />
      )}
    </>
  );
}

function CountCard({
  pending,
  busy,
  onChange,
  onSave,
  onDiscard,
}: {
  pending: Pending;
  busy: boolean;
  onChange: (next: Pending) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations();
  const setCounted = (value: number) =>
    onChange({
      ...pending,
      counted: Math.max(
        0,
        Math.min(QUANTITY_MAX, Number.isNaN(value) ? 0 : value),
      ),
    });
  const difference =
    pending.systemQuantity === null
      ? null
      : pending.counted - pending.systemQuantity;

  return (
    <div
      className="bg-card border-primary/50 flex flex-col gap-4 rounded-xl border-2 p-4 shadow-sm"
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          !(event.target instanceof HTMLButtonElement)
        ) {
          event.preventDefault();
          onSave();
        }
      }}
    >
      <div>
        <p
          className="font-display line-clamp-2 text-lg leading-tight font-semibold wrap-anywhere"
          title={pending.article.name}
        >
          {pending.article.name}
        </p>
        <p className="text-muted-foreground font-mono text-xs">
          {pending.article.code}
          {pending.location && ` · ${pending.location}`}
        </p>
        {pending.systemQuantity !== null && (
          <p className="mt-1 text-sm">
            {t("inventory.stocktake.system")}{" "}
            <Quantity
              value={pending.systemQuantity}
              unit={pending.article.unit}
            />
            {" · "}
            {t("inventory.stocktake.difference")}{" "}
            {difference ? (
              <Quantity value={difference} signed />
            ) : (
              <span className="text-muted-foreground">±0</span>
            )}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          aria-label={t("inventory.scan.less")}
          onClick={() => setCounted(pending.counted - 1)}
          disabled={pending.counted <= 0}
        >
          <IconMinus />
        </Button>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={QUANTITY_MAX}
          value={pending.counted}
          // a scan keeps the focus in the barcode field for the next label
          autoFocus={pending.manual}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setCounted(event.target.valueAsNumber)}
          aria-label={t("inventory.stocktake.countedQuantity")}
          className="h-12 w-28 text-center text-lg font-semibold tabular-nums"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          aria-label={t("inventory.scan.more")}
          onClick={() => setCounted(pending.counted + 1)}
        >
          <IconPlus />
        </Button>
        <span className="text-muted-foreground text-sm">
          {t(`common.unitNames.${pending.article.unit}`)}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="lg"
          className="h-12 flex-1"
          loading={busy}
          onClick={onSave}
        >
          <IconCheck aria-hidden="true" />
          {t("inventory.stocktake.saveCount", { quantity: pending.counted })}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="h-12"
          onClick={onDiscard}
        >
          {t("inventory.scan.discard")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {t("inventory.stocktake.countHint")}
      </p>
    </div>
  );
}

function CompleteDialog({
  stocktake,
  differences,
  setOpen,
  onDone,
}: {
  stocktake: Stocktake;
  differences: number;
  setOpen: (open: boolean) => void;
  onDone: () => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const complete = api.stocktake.complete.useMutation();

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("inventory.stocktake.completeTitle")}
      description={t("inventory.stocktake.completeDescription", {
        counted: stocktake.items.length,
        differences,
      })}
      submitLabel={t("inventory.stocktake.complete")}
      schema={z.object({
        comment: z.string().trim().min(1).max(COMMENT_MAX),
        zeroUncounted: z.boolean(),
      })}
      defaultValues={{
        comment:
          stocktake.comment ??
          t("inventory.stocktake.defaultComment", {
            date: format.dateTime(stocktake.createdAt, { dateStyle: "medium" }),
          }),
        zeroUncounted: false,
      }}
      onSubmit={async (values) => {
        const result = await complete
          .mutateAsync({ id: stocktake.id, ...values })
          .catch((error: unknown) => {
            const message = inventoryErrorMessage(t, error);
            if (message) throw new FormSubmitError(message);
            throw error;
          });
        toast.success(
          t("inventory.stocktake.completed", {
            adjustments: result.adjustments,
          }),
        );
        onDone();
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          <TextField
            control={control}
            name="comment"
            label={t("inventory.article.adjustComment")}
            description={t("inventory.stocktake.commentHint")}
            required
            maxLength={COMMENT_MAX}
          />
          {stocktake.uncounted.length > 0 && (
            <SwitchField
              control={control}
              name="zeroUncounted"
              destructive
              label={t("inventory.stocktake.zeroUncounted", {
                count: stocktake.uncounted.length,
              })}
              description={t("inventory.stocktake.zeroUncountedHint")}
            />
          )}
        </>
      )}
    </FormDialog>
  );
}
