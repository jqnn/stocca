"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { z } from "zod";
import { IconCalendarEvent, IconPlus } from "@tabler/icons-react";
import { WarehouseRole, type ReservationStatus } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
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
import { TextField } from "~/components/forms/text-field";
import { StatusPill } from "~/components/inventory/format";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { TicketNumber } from "~/components/inventory/ticket-number";
import { useActiveWarehouse } from "~/components/inventory/use-active-warehouse";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import {
  EMPTY_RECIPIENT,
  RecipientField,
  recipientPayload,
  type RecipientValue,
} from "~/components/inventory/recipient-input";
import { localDate } from "~/lib/local-day";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { COMMENT_MAX, TICKET_MAX, VARCHAR_MAX } from "~/lib/validators/limits";

export function ReservationStatusPill({
  status,
}: {
  status: ReservationStatus;
}) {
  const t = useTranslations("inventory.reservations.status");
  return (
    <StatusPill
      tone={
        status === "OPEN"
          ? "warning"
          : status === "FULFILLED"
            ? "info"
            : "muted"
      }
    >
      {t(status)}
    </StatusPill>
  );
}

/** "YYYY-MM-DD" of a date column (stored as midnight UTC). */
export function dayOf(date: Date | null) {
  return date ? date.toISOString().slice(0, 10) : "";
}

/** Whether a due date (midnight UTC) lies before today. */
export function isOverdue(date: Date | null) {
  return date !== null && dayOf(date) < localDate(new Date());
}

export function recipientLabel(row: {
  recipientUser: { displayName: string | null; userName: string } | null;
  recipientName: string | null;
}) {
  return row.recipientUser
    ? (row.recipientUser.displayName ?? row.recipientUser.userName)
    : row.recipientName;
}

export function ReservationsView() {
  const t = useTranslations();
  const format = useFormatter();
  const router = useRouter();
  const { warehouses, active, boxQuery, none } = useActiveWarehouse();
  const [chosen, setChosen] = React.useState<number | null>(null);
  const [all, setAll] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const warehouseId = chosen ?? active?.id ?? null;

  const list = api.reservation.list.useQuery(
    { warehouseId: warehouseId ?? 0, status: all ? "all" : "open" },
    {
      enabled: warehouseId !== null,
      placeholderData: (previous) => previous,
    },
  );
  const canCreate =
    list.data !== undefined &&
    !list.isPlaceholderData &&
    hasWarehouseRole(list.data.role, WarehouseRole.STAFF);

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("inventory.reservations.title")}</TableHead>
      <TableHead>{t("inventory.journal.recipient")}</TableHead>
      <TableHead>{t("inventory.journal.ticketColumn")}</TableHead>
      <TableHead>{t("inventory.reservations.dueDate")}</TableHead>
      <TableHead className="text-right">
        {t("inventory.reservations.pieces")}
      </TableHead>
      <TableHead>{t("common.state")}</TableHead>
    </TableRow>
  );

  return (
    <>
      <PageHeader
        title={t("common.sidebar.reservations")}
        description={t("inventory.reservations.description")}
        actions={
          <>
            <WarehouseSelect
              warehouses={warehouses}
              value={warehouseId}
              onChange={(id) => id && setChosen(id)}
            />
            {canCreate && (
              <Button onClick={() => setCreateOpen(true)}>
                <IconPlus aria-hidden="true" />
                {t("inventory.reservations.new")}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 flex justify-end">
        <Label className="h-9 gap-2 text-sm font-normal">
          <Switch checked={all} onCheckedChange={setAll} />
          {t("inventory.reservations.showClosed")}
        </Label>
      </div>

      {none ? (
        <NoWarehouses />
      ) : (
        <DataView
          query={boxQuery(list, warehouseId)}
          errorTitle={t("errors.load.reservations")}
          skeleton={
            <TableSkeleton
              head={head}
              cells={[
                { width: "w-48", sub: "w-24" },
                { width: "w-28" },
                { width: "w-16" },
                { width: "w-20" },
                { width: "w-24", align: "right" },
                { shape: "pill", width: "w-16" },
              ]}
            />
          }
          isEmpty={(data) => data.rows.length === 0}
          empty={
            <EmptyState
              icon={<IconCalendarEvent />}
              title={t(
                all
                  ? "inventory.reservations.emptyAll"
                  : "inventory.reservations.empty",
              )}
              description={t("inventory.reservations.emptyHint")}
              action={
                canCreate && (
                  <Button onClick={() => setCreateOpen(true)}>
                    <IconPlus aria-hidden="true" />
                    {t("inventory.reservations.new")}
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
                  {data.rows.map((row) => {
                    const overdue =
                      row.status === "OPEN" && isOverdue(row.dueDate);
                    return (
                      <TableRow key={row.id}>
                        <TableCell
                          className="max-w-72 truncate"
                          title={row.title}
                        >
                          <Link
                            href={`/dashboard/reservations/${row.id}`}
                            className="font-medium hover:underline"
                          >
                            {row.title}
                          </Link>
                          <div className="text-muted-foreground truncate text-xs">
                            {row.createdBy?.displayName ??
                              row.createdBy?.userName}
                          </div>
                        </TableCell>
                        <TableCell
                          className="max-w-48 truncate"
                          title={recipientLabel(row) ?? undefined}
                        >
                          {recipientLabel(row) ?? <Missing />}
                        </TableCell>
                        <TableCell
                          className="max-w-40 truncate font-mono text-xs"
                          title={row.ticket ?? undefined}
                        >
                          {row.ticket ? (
                            <TicketNumber ticket={row.ticket} />
                          ) : (
                            <Missing />
                          )}
                        </TableCell>
                        <TableCell
                          className={
                            overdue ? "text-destructive font-medium" : undefined
                          }
                        >
                          {row.dueDate ? (
                            format.dateTime(row.dueDate, {
                              dateStyle: "medium",
                              timeZone: "UTC",
                            })
                          ) : (
                            <Missing />
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.issued > 0 && row.issued < row.pieces
                            ? t("inventory.reservations.piecesIssued", {
                                issued: row.issued,
                                pieces: row.pieces,
                                articles: row._count.items,
                              })
                            : t("inventory.reservations.piecesCount", {
                                pieces: row.pieces,
                                articles: row._count.items,
                              })}
                        </TableCell>
                        <TableCell>
                          <ReservationStatusPill status={row.status} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </DataView>
      )}

      {createOpen && warehouseId && (
        <ReservationFormDialog
          warehouseId={warehouseId}
          warehouseName={
            warehouses.find((warehouse) => warehouse.id === warehouseId)
              ?.name ?? ""
          }
          setOpen={setCreateOpen}
          onSaved={(id) => router.push(`/dashboard/reservations/${id}`)}
        />
      )}
    </>
  );
}

type Reservation = RouterOutputs["reservation"]["get"];

/** Creates a reservation in a warehouse, or edits `reservation`. */
export function ReservationFormDialog({
  reservation,
  warehouseId,
  warehouseName,
  setOpen,
  onSaved,
}: {
  reservation?: Reservation;
  warehouseId: number;
  warehouseName: string;
  setOpen: (open: boolean) => void;
  onSaved: (id: number) => void;
}) {
  const t = useTranslations();
  const create = api.reservation.create.useMutation();
  const update = api.reservation.update.useMutation();

  return (
    <FormDialog
      open
      setOpen={setOpen}
      contentClassName="sm:max-w-lg"
      title={t(
        reservation
          ? "inventory.reservations.editTitle"
          : "inventory.reservations.newTitle",
      )}
      description={t("inventory.reservations.formDescription", {
        warehouse: warehouseName,
      })}
      submitLabel={t(reservation ? "common.save" : "common.create")}
      schema={z.object({
        title: z.string().trim().min(1).max(VARCHAR_MAX),
        recipient: z.custom<RecipientValue>(),
        ticket: z.string().trim().max(TICKET_MAX),
        dueDate: z.string(),
        comment: z.string().trim().max(COMMENT_MAX),
      })}
      defaultValues={{
        title: reservation?.title ?? "",
        recipient: reservation
          ? {
              userId: reservation.recipientUser?.id ?? null,
              name: recipientLabel(reservation) ?? "",
            }
          : EMPTY_RECIPIENT,
        ticket: reservation?.ticket ?? "",
        dueDate: dayOf(reservation?.dueDate ?? null),
        comment: reservation?.comment ?? "",
      }}
      onSubmit={async (values) => {
        const fields = {
          title: values.title,
          ...recipientPayload(values.recipient),
          ticket: values.ticket || null,
          dueDate: values.dueDate || null,
          comment: values.comment || null,
        };
        const saved = await (
          reservation
            ? update.mutateAsync({ id: reservation.id, ...fields })
            : create.mutateAsync({ warehouseId, ...fields })
        ).catch((error: unknown) => {
          const message = inventoryErrorMessage(t, error);
          if (message) throw new FormSubmitError(message);
          throw error;
        });
        onSaved(saved.id);
        setOpen(false);
      }}
    >
      {({ control, register }) => (
        <>
          <TextField
            control={control}
            name="title"
            label={t("inventory.reservations.title")}
            placeholder={t("inventory.reservations.titlePlaceholder")}
            required
            maxLength={VARCHAR_MAX}
          />
          <RecipientField
            control={control}
            name="recipient"
            label={t("inventory.recipient.label")}
            description={t("inventory.recipient.hint")}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              control={control}
              name="ticket"
              label={t("inventory.journal.ticket")}
              placeholder={t("inventory.recipient.ticketPlaceholder")}
              maxLength={TICKET_MAX}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="reservation-due">
                {t("inventory.reservations.dueDateOptional")}
              </Label>
              <input
                id="reservation-due"
                type="date"
                {...register("dueDate")}
                className="border-input dark:bg-input/30 h-9 rounded-md border bg-transparent px-3 text-sm shadow-xs"
              />
            </div>
          </div>
          <TextField
            control={control}
            name="comment"
            label={t("inventory.scan.comment")}
            maxLength={COMMENT_MAX}
          />
        </>
      )}
    </FormDialog>
  );
}
