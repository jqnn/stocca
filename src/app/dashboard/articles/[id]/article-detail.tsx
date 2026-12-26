"use client";

import * as React from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  IconAdjustmentsHorizontal,
  IconArrowsExchange,
  IconBarcode,
  IconDots,
  IconEdit,
  IconExternalLink,
  IconPackageExport,
  IconPackageImport,
  IconPlayerPause,
  IconPlayerPlay,
  IconPrinter,
  IconSettings,
  IconShoppingCart,
  IconShoppingCartOff,
  IconStack2,
  IconTruckReturn,
} from "@tabler/icons-react";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { EntityTitle, PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Missing } from "~/components/states/missing";
import { DetailView } from "~/components/states/detail-view";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { Quantity, StatusPill } from "~/components/inventory/format";
import { LabelDialog } from "~/components/inventory/label-dialog";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { JournalList } from "~/components/inventory/journal-list";
import { showInventoryError } from "~/components/inventory/errors";
import { compatibleDevices } from "~/lib/article-search";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { ArticleFormDialog } from "~/app/dashboard/articles/article-form-dialog";
import {
  StockActionDialog,
  type StockAction,
} from "~/app/dashboard/articles/[id]/stock-dialogs";

type Article = RouterOutputs["article"]["get"];
type StockRow = Article["stocks"][number];

export function ArticleDetail({ id }: { id: number }) {
  const t = useTranslations();
  const query = api.article.get.useQuery({ id });

  return (
    <DetailView
      query={query}
      back={{
        href: "/dashboard/articles",
        label: t("common.sidebar.articles"),
      }}
      errorTitle={t("errors.load.article")}
      aside
    >
      {(data) => <LoadedArticle article={data} />}
    </DetailView>
  );
}

function LoadedArticle({ article }: { article: Article }) {
  const { id } = article;
  const t = useTranslations();
  const format = useFormatter();
  const utils = api.useUtils();
  const setActive = api.article.setActive.useMutation();
  const clearOrdered = api.stock.clearOrdered.useMutation();

  const [editOpen, setEditOpen] = React.useState(false);
  const [labelOpen, setLabelOpen] = React.useState(false);
  const [toggleOpen, setToggleOpen] = React.useState(false);
  const [action, setAction] = React.useState<{
    row: StockRow;
    action: StockAction;
  } | null>(null);

  const reload = React.useCallback(() => {
    void utils.article.get.invalidate({ id });
    void utils.booking.journal.invalidate();
  }, [utils, id]);

  const devices = compatibleDevices(article.compatibleWith);
  const facts: [string, React.ReactNode][] = [
    [t("inventory.articles.code"), <code key="code">{article.code}</code>],
    [t("inventory.articles.category"), article.category.name],
    [t("inventory.articles.unit"), t(`common.unitNames.${article.unit}`)],
    [t("inventory.articles.manufacturer"), article.manufacturer],
    [t("inventory.articles.manufacturerNumber"), article.manufacturerNumber],
    [
      t("inventory.articles.compatibleWith"),
      devices.length > 0 && (
        <ul key="devices">
          {devices.map((device, index) => (
            <li key={index}>{device}</li>
          ))}
        </ul>
      ),
    ],
    [t("inventory.articles.supplier"), article.supplier],
    [
      t("inventory.articles.orderUrl"),
      article.orderUrl && (
        <a
          key="url"
          href={article.orderUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex max-w-full items-center gap-1 break-all underline"
        >
          {hostOf(article.orderUrl)}
          <IconExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
        </a>
      ),
    ],
    [
      t("common.createdAt"),
      `${format.dateTime(article.createdAt, { dateStyle: "medium" })}${
        article.createdBy
          ? ` · ${article.createdBy.displayName ?? article.createdBy.userName}`
          : ""
      }`,
    ],
  ];

  return (
    <>
      <PageHeader
        back={{
          href: "/dashboard/articles",
          label: t("common.sidebar.articles"),
        }}
        title={
          <EntityTitle name={article.name}>
            {!article.active && (
              <StatusPill tone="muted">
                {t("inventory.articles.inactive")}
              </StatusPill>
            )}
          </EntityTitle>
        }
        description={article.description}
        actions={
          <>
            <Button variant="outline" onClick={() => setLabelOpen(true)}>
              <IconPrinter aria-hidden="true" />
              {t("inventory.labels.print")}
            </Button>
            {article.canEdit && (
              <>
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  <IconEdit aria-hidden="true" />
                  {t("common.edit")}
                </Button>
                <Button variant="ghost" onClick={() => setToggleOpen(true)}>
                  {article.active ? (
                    <IconPlayerPause aria-hidden="true" />
                  ) : (
                    <IconPlayerPlay aria-hidden="true" />
                  )}
                  {t(
                    article.active
                      ? "inventory.articles.deactivate"
                      : "inventory.articles.activate",
                  )}
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <aside className="flex flex-col gap-4">
          {article.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- data URL
            <img
              src={article.image}
              alt={article.name}
              className="aspect-square w-full rounded-xl border object-cover"
            />
          ) : (
            <div
              aria-hidden="true"
              className="bg-muted text-muted-foreground grid aspect-square w-full place-items-center rounded-xl"
            >
              <IconBarcode className="size-12" />
            </div>
          )}
          <dl className="grid gap-3 text-sm">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted-foreground text-xs">{label}</dt>
                <dd className="wrap-anywhere">
                  {value === null || value === undefined || value === "" ? (
                    <span className="text-muted-foreground">
                      {t("common.notSet")}
                    </span>
                  ) : (
                    value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </aside>

        <div className="flex min-w-0 flex-col gap-8">
          <section
            aria-labelledby="stock-heading"
            className="flex flex-col gap-3"
          >
            <h2
              id="stock-heading"
              className="font-display text-lg font-semibold"
            >
              {t("inventory.article.stockPerWarehouse")}
            </h2>
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t("inventory.warehouse")}</TableHead>
                    <TableHead className="text-right">
                      {t("inventory.stock.quantity")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("inventory.stock.minQuantity")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("inventory.stock.targetQuantity")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("inventory.reservations.reserved")}
                    </TableHead>
                    <TableHead>{t("inventory.stock.location")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {article.stocks.map((row) => (
                    <TableRow key={row.warehouseId}>
                      <TableCell
                        className="max-w-48 truncate font-medium"
                        title={row.warehouseName}
                      >
                        {row.warehouseName}
                      </TableCell>
                      <TableCell className="text-right">
                        <Quantity
                          value={row.quantity}
                          unit={article.unit}
                          minQuantity={row.minQuantity}
                          reserved={row.reserved}
                        />
                      </TableCell>
                      <TableCell className="text-muted-foreground text-right tabular-nums">
                        {row.minQuantity ? (
                          format.number(row.minQuantity)
                        ) : (
                          <Missing />
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-right tabular-nums">
                        {row.targetQuantity ? (
                          format.number(row.targetQuantity)
                        ) : (
                          <Missing />
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.reserved > 0 ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            {format.number(row.reserved)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">–</span>
                        )}
                      </TableCell>
                      <TableCell
                        className="text-muted-foreground max-w-40 truncate"
                        title={row.location ?? undefined}
                      >
                        {row.location ?? <Missing />}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-2">
                          {row.orderedAt && (
                            <StatusPill tone="info">
                              {row.orderedQuantity
                                ? t("inventory.reorder.orderedCount", {
                                    quantity: row.orderedQuantity,
                                  })
                                : t("inventory.reorder.ordered")}
                            </StatusPill>
                          )}
                          <RowMenu
                            row={row}
                            active={article.active}
                            onAction={(next) =>
                              setAction({ row, action: next })
                            }
                            onClearOrdered={() =>
                              clearOrdered
                                .mutateAsync({
                                  articleId: article.id,
                                  warehouseId: row.warehouseId,
                                })
                                .then(reload)
                                .catch((error: unknown) =>
                                  showInventoryError(t, error),
                                )
                            }
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>

          <section
            aria-labelledby="history-heading"
            className="flex flex-col gap-3"
          >
            <h2
              id="history-heading"
              className="font-display text-lg font-semibold"
            >
              {t("inventory.article.history")}
            </h2>
            <JournalList
              filter={{ articleId: article.id }}
              showArticle={false}
              pageSize={20}
              onChanged={reload}
            />
          </section>
        </div>
      </div>

      {editOpen && (
        <ArticleFormDialog
          open={editOpen}
          setOpen={setEditOpen}
          article={article}
          onSaved={() => {
            reload();
            void utils.article.page.invalidate();
          }}
        />
      )}
      {labelOpen && (
        <LabelDialog
          open={labelOpen}
          setOpen={setLabelOpen}
          articleIds={[article.id]}
          onPrinted={reload}
        />
      )}
      {toggleOpen && (
        <ConfirmDialog
          open
          setOpen={setToggleOpen}
          title={t(
            article.active
              ? "inventory.articles.deactivateTitle"
              : "inventory.articles.activateTitle",
          )}
          description={t(
            article.active
              ? "inventory.articles.deactivateDescription"
              : "inventory.articles.activateDescription",
          )}
          confirmLabel={t(
            article.active
              ? "inventory.articles.deactivate"
              : "inventory.articles.activate",
          )}
          onConfirm={async () => {
            await setActive.mutateAsync({
              id: article.id,
              active: !article.active,
            });
            reload();
            void utils.article.page.invalidate();
          }}
        />
      )}
      {action && (
        <StockActionDialog
          article={article}
          row={action.row}
          action={action.action}
          onClose={() => setAction(null)}
          onDone={reload}
        />
      )}
    </>
  );
}

/** The host of a link, or the text itself if it is no valid address. */
function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function RowMenu({
  row,
  active,
  onAction,
  onClearOrdered,
}: {
  row: StockRow;
  active: boolean;
  onAction: (action: StockAction) => void;
  onClearOrdered: () => void;
}) {
  const t = useTranslations();
  const staff = hasWarehouseRole(row.role, WarehouseRole.STAFF);
  const manager = row.role === WarehouseRole.MANAGER;
  if (!staff) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("inventory.article.actions", {
            warehouse: row.warehouseName,
          })}
        >
          <IconDots />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {active && (
          <>
            <DropdownMenuItem onSelect={() => onAction("WITHDRAWAL")}>
              <IconPackageExport aria-hidden="true" />
              {t("common.bookingTypes.WITHDRAWAL")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction("RECEIPT")}>
              <IconPackageImport aria-hidden="true" />
              {t("common.bookingTypes.RECEIPT")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction("RETURN")}>
              <IconTruckReturn aria-hidden="true" />
              {t("common.bookingTypes.RETURN")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction("INITIAL")}>
              <IconStack2 aria-hidden="true" />
              {t("common.bookingTypes.INITIAL")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction("TRANSFER")}>
              <IconArrowsExchange aria-hidden="true" />
              {t("inventory.article.transferTitle")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {row.orderedAt ? (
              <DropdownMenuItem onSelect={onClearOrdered}>
                <IconShoppingCartOff aria-hidden="true" />
                {t("inventory.reorder.clear")}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => onAction("ORDERED")}>
                <IconShoppingCart aria-hidden="true" />
                {t("inventory.reorder.mark")}
              </DropdownMenuItem>
            )}
          </>
        )}
        {manager && (
          <>
            <DropdownMenuItem onSelect={() => onAction("ADJUST")}>
              <IconAdjustmentsHorizontal aria-hidden="true" />
              {t("inventory.article.adjustTitle")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction("SETTINGS")}>
              <IconSettings aria-hidden="true" />
              {t("inventory.article.settingsTitle")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
