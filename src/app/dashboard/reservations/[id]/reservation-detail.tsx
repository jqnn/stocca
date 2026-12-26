"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconCalendarEvent,
  IconCheck,
  IconEdit,
  IconPackageExport,
  IconPackages,
  IconTicket,
  IconTrash,
  IconUser,
  IconX,
} from "@tabler/icons-react";
import { api, type RouterOutputs } from "~/trpc/react";
import { EntityTitle, PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Missing } from "~/components/states/missing";
import { DetailView } from "~/components/states/detail-view";
import { EmptyState } from "~/components/ui/empty-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { Quantity } from "~/components/inventory/format";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { JournalList } from "~/components/inventory/journal-list";
import { ArticlePicker } from "~/components/inventory/article-picker";
import { TicketNumber } from "~/components/inventory/ticket-number";
import { showInventoryError } from "~/components/inventory/errors";
import { QUANTITY_MAX } from "~/lib/validators/limits";
import { QuantityInput } from "~/app/dashboard/kits/[id]/kit-detail";
import {
  IssueDialog,
  remainingOf,
} from "~/app/dashboard/reservations/[id]/issue-dialog";
import {
  isOverdue,
  recipientLabel,
  ReservationFormDialog,
  ReservationStatusPill,
} from "~/app/dashboard/reservations/reservations-view";

export function ReservationDetail({ id }: { id: number }) {
  const t = useTranslations();
  const query = api.reservation.get.useQuery({ id });

  return (
    <DetailView
      query={query}
      back={{
        href: "/dashboard/reservations",
        label: t("common.sidebar.reservations"),
      }}
      errorTitle={t("errors.load.reservation")}
    >
      {(data) => <LoadedReservation data={data} />}
    </DetailView>
  );
}

function LoadedReservation({
  data,
}: {
  data: RouterOutputs["reservation"]["get"];
}) {
  const { id } = data;
  const t = useTranslations();
  const format = useFormatter();
  const utils = api.useUtils();
  const setItem = api.reservation.setItem.useMutation({
    // a changed quantity shows right away and is taken back if saving fails;
    // removing an article waits for the server
    onMutate: async ({ articleId, quantity }) => {
      await utils.reservation.get.cancel({ id });
      const previous = utils.reservation.get.getData({ id });
      if (quantity > 0) {
        utils.reservation.get.setData({ id }, (old) =>
          old
            ? {
                ...old,
                items: old.items.map((item) =>
                  item.article.id === articleId ? { ...item, quantity } : item,
                ),
              }
            : old,
        );
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        utils.reservation.get.setData({ id }, context.previous);
      }
      showInventoryError(t, error);
    },
    onSettled: () => reload(),
  });
  const cancel = api.reservation.cancel.useMutation();
  const [editOpen, setEditOpen] = React.useState(false);
  const [fulfillOpen, setFulfillOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);

  const reload = React.useCallback(() => {
    void utils.reservation.get.invalidate({ id });
    void utils.reservation.list.invalidate();
  }, [utils, id]);

  const saveItem = (articleId: number, quantity: number) =>
    setItem.mutate({ reservationId: id, articleId, quantity });
  const removing =
    setItem.isPending && setItem.variables.quantity === 0
      ? setItem.variables.articleId
      : null;
  const isShort = (item: (typeof data.items)[number]) =>
    remainingOf(item) > 0 && item.available < remainingOf(item);
  const short = data.items.filter(isShort);
  const remaining = data.items.reduce(
    (sum, item) => sum + remainingOf(item),
    0,
  );
  const started = data.items.some((item) => item.issued > 0);
  const recipient = recipientLabel(data);
  const overdue = data.status === "OPEN" && isOverdue(data.dueDate);

  return (
    <>
      <PageHeader
        back={{
          href: "/dashboard/reservations",
          label: t("common.sidebar.reservations"),
        }}
        title={
          <EntityTitle name={data.title}>
            <ReservationStatusPill status={data.status} />
          </EntityTitle>
        }
        description={t("inventory.reservations.inWarehouse", {
          warehouse: data.warehouse.name,
        })}
        actions={
          data.canEdit && (
            <>
              <Button
                onClick={() => setFulfillOpen(true)}
                disabled={remaining === 0}
              >
                <IconPackageExport aria-hidden="true" />
                {t("inventory.reservations.fulfill")}
              </Button>
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <IconEdit aria-hidden="true" />
                {t("common.edit")}
              </Button>
              <Button variant="ghost" onClick={() => setCancelOpen(true)}>
                {started ? (
                  <IconCheck aria-hidden="true" />
                ) : (
                  <IconX aria-hidden="true" />
                )}
                {t(
                  started
                    ? "inventory.reservations.close"
                    : "inventory.reservations.cancel",
                )}
              </Button>
            </>
          )
        }
      />

      <div className="mb-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {recipient && (
          <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
            <IconUser
              className="text-muted-foreground size-4 shrink-0"
              aria-hidden="true"
            />
            <span className="min-w-0 truncate" title={recipient}>
              {recipient}
            </span>
          </span>
        )}
        {data.ticket && (
          <span className="inline-flex items-center gap-1.5 font-mono">
            <IconTicket
              className="text-muted-foreground size-4"
              aria-hidden="true"
            />
            <TicketNumber ticket={data.ticket} />
          </span>
        )}
        {data.dueDate && (
          <span
            className={
              overdue
                ? "text-destructive inline-flex items-center gap-1.5 font-medium"
                : "inline-flex items-center gap-1.5"
            }
          >
            <IconCalendarEvent
              className="text-muted-foreground size-4"
              aria-hidden="true"
            />
            {t("inventory.reservations.dueOn", {
              date: format.dateTime(data.dueDate, {
                dateStyle: "medium",
                timeZone: "UTC",
              }),
            })}
          </span>
        )}
        {data.comment && (
          <span className="text-muted-foreground min-w-0 wrap-anywhere">
            {data.comment}
          </span>
        )}
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="items">
        <h2 id="items" className="font-display text-lg font-semibold">
          {t("inventory.reservations.items")}
        </h2>
        {data.canEdit && (
          <div className="flex flex-col gap-3 lg:flex-row">
            <ArticlePicker
              label={t("inventory.reservations.addArticle")}
              onPick={(article) => {
                const existing = data.items.find(
                  (item) => item.article.id === article.id,
                );
                saveItem(article.id, (existing?.quantity ?? 0) + 1);
              }}
            />
            <AddKit reservationId={id} onAdded={reload} />
          </div>
        )}
        {short.length > 0 && data.status === "OPEN" && (
          <p className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-800 dark:text-amber-300">
            <IconAlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            {t("inventory.reservations.shortHint", { count: short.length })}
          </p>
        )}
        {data.items.length === 0 ? (
          <EmptyState
            icon={<IconPackages />}
            title={t("inventory.reservations.noItems")}
            description={
              data.canEdit ? t("inventory.reservations.noItemsHint") : undefined
            }
          />
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("inventory.journal.article")}</TableHead>
                  <TableHead>{t("inventory.stock.location")}</TableHead>
                  <TableHead className="text-right">
                    {t("inventory.reservations.reserved")}
                  </TableHead>
                  {started && (
                    <TableHead className="text-right">
                      {t("inventory.reservations.issued")}
                    </TableHead>
                  )}
                  {data.status === "OPEN" && (
                    <>
                      <TableHead className="text-right">
                        {t("inventory.stock.quantity")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("inventory.reservations.available")}
                      </TableHead>
                    </>
                  )}
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((item) => (
                  <TableRow key={item.article.id}>
                    <TableCell
                      className="max-w-72 truncate"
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
                    <TableCell className="text-right">
                      {data.canEdit ? (
                        <QuantityInput
                          value={item.quantity}
                          min={Math.max(item.issued, 1)}
                          label={t("inventory.reservations.reserved")}
                          onCommit={(quantity) =>
                            saveItem(item.article.id, quantity)
                          }
                        />
                      ) : (
                        <Quantity
                          value={item.quantity}
                          unit={item.article.unit}
                        />
                      )}
                    </TableCell>
                    {started && (
                      <TableCell className="text-right tabular-nums">
                        {format.number(item.issued)}
                      </TableCell>
                    )}
                    {data.status === "OPEN" && (
                      <>
                        <TableCell className="text-right tabular-nums">
                          {format.number(item.stock)}
                        </TableCell>
                        <TableCell
                          className={
                            isShort(item)
                              ? "text-destructive text-right font-medium tabular-nums"
                              : "text-right tabular-nums"
                          }
                        >
                          {format.number(item.available)}
                        </TableCell>
                      </>
                    )}
                    <TableCell className="text-right">
                      {data.canEdit && item.issued === 0 && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t("inventory.kits.removeArticle")}
                          title={t("inventory.kits.removeArticle")}
                          loading={removing === item.article.id}
                          onClick={() => saveItem(item.article.id, 0)}
                        >
                          <IconTrash />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {data.hasBookings && (
        <section className="mt-8 flex flex-col gap-3" aria-labelledby="booked">
          <h2 id="booked" className="font-display text-lg font-semibold">
            {t("inventory.reservations.booked")}
          </h2>
          <JournalList
            filter={{ reservationId: id }}
            showWarehouse={false}
            onChanged={reload}
          />
        </section>
      )}

      {editOpen && (
        <ReservationFormDialog
          reservation={data}
          warehouseId={data.warehouseId}
          warehouseName={data.warehouse.name}
          setOpen={setEditOpen}
          onSaved={reload}
        />
      )}
      {fulfillOpen && (
        <IssueDialog
          reservation={data}
          setOpen={setFulfillOpen}
          onIssued={() => {
            reload();
            void utils.booking.invalidate();
          }}
        />
      )}
      {cancelOpen && (
        <ConfirmDialog
          open
          setOpen={setCancelOpen}
          destructive={!started}
          title={t(
            started
              ? "inventory.reservations.closeTitle"
              : "inventory.reservations.cancelTitle",
          )}
          description={
            started
              ? t("inventory.reservations.closeDescription", {
                  count: remaining,
                })
              : t("inventory.reservations.cancelDescription")
          }
          confirmLabel={t(
            started
              ? "inventory.reservations.close"
              : "inventory.reservations.cancel",
          )}
          onConfirm={async () => {
            await cancel.mutateAsync({ id });
            reload();
          }}
        />
      )}
    </>
  );
}

/** Adds the articles of a kit (times a quantity) to the reservation. */
function AddKit({
  reservationId,
  onAdded,
}: {
  reservationId: number;
  onAdded: () => void;
}) {
  const t = useTranslations();
  const kits = api.kit.list.useQuery({});
  const addKit = api.reservation.addKit.useMutation();
  const [kitId, setKitId] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);

  if (!kits.data || kits.data.length === 0) return null;

  return (
    <div className="flex shrink-0 gap-2">
      <Select value={kitId} onValueChange={setKitId}>
        <SelectTrigger
          className="w-full sm:w-56"
          aria-label={t("inventory.reservations.chooseKit")}
        >
          <SelectValue placeholder={t("inventory.reservations.chooseKit")} />
        </SelectTrigger>
        <SelectContent>
          {kits.data.map((kit) => (
            <SelectItem key={kit.id} value={String(kit.id)}>
              {kit.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        type="number"
        min={1}
        max={QUANTITY_MAX}
        value={quantity}
        onChange={(event) =>
          setQuantity(Math.max(1, Math.trunc(event.target.valueAsNumber) || 1))
        }
        aria-label={t("inventory.kits.kitQuantity")}
        className="w-20 tabular-nums"
      />
      <Button
        variant="outline"
        loading={addKit.isPending}
        disabled={!kitId}
        onClick={() =>
          addKit
            .mutateAsync({ reservationId, kitId: Number(kitId), quantity })
            .then(() => {
              setKitId("");
              setQuantity(1);
              onAdded();
            })
            .catch((error: unknown) => showInventoryError(t, error))
        }
      >
        {t("inventory.reservations.addKit")}
      </Button>
    </div>
  );
}
