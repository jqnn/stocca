"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { toast } from "sonner";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { FormDialog, FormSubmitError } from "~/components/forms/form-dialog";
import { NumberField } from "~/components/forms/number-field";
import { TextField } from "~/components/forms/text-field";
import { SelectField } from "~/components/forms/select-field";
import {
  COMMENT_MAX,
  QUANTITY_MAX,
  VARCHAR_MAX,
} from "~/lib/validators/limits";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import {
  EMPTY_RECIPIENT,
  RecipientField,
  recipientPayload,
  type RecipientValue,
} from "~/components/inventory/recipient-input";
import { reorderSuggestion } from "~/lib/reorder";
import { TICKET_MAX } from "~/lib/validators/limits";

type Article = RouterOutputs["article"]["get"];
type StockRow = Article["stocks"][number];

export type StockAction =
  | "WITHDRAWAL"
  | "RECEIPT"
  | "RETURN"
  | "INITIAL"
  | "TRANSFER"
  | "ADJUST"
  | "SETTINGS"
  | "ORDERED";

const quantity = z.number().int().min(1).max(QUANTITY_MAX);
const count = z.number().int().min(0).max(QUANTITY_MAX);
const comment = z.string().trim().max(COMMENT_MAX);
const recipient = z.custom<RecipientValue>();
const ticket = z.string().trim().max(TICKET_MAX);

function useRethrow() {
  const t = useTranslations();
  return (error: unknown): never => {
    const message = inventoryErrorMessage(t, error);
    if (message) throw new FormSubmitError(message);
    throw error;
  };
}

/** Opens the dialog of `action` for one warehouse row of the article page. */
export function StockActionDialog({
  article,
  row,
  action,
  onClose,
  onDone,
}: {
  article: Article;
  row: StockRow;
  action: StockAction;
  onClose: () => void;
  onDone: () => void;
}) {
  const setOpen = (open: boolean) => {
    if (!open) onClose();
  };
  const props = { article, row, setOpen, onDone };
  switch (action) {
    case "WITHDRAWAL":
    case "RECEIPT":
    case "RETURN":
    case "INITIAL":
      return <BookDialog {...props} type={action} />;
    case "TRANSFER":
      return <TransferDialog {...props} />;
    case "ADJUST":
      return <AdjustDialog {...props} />;
    case "SETTINGS":
      return <SettingsDialog {...props} />;
    case "ORDERED":
      return <OrderedDialog {...props} />;
  }
}

type DialogProps = {
  article: Article;
  row: StockRow;
  setOpen: (open: boolean) => void;
  onDone: () => void;
};

function BookDialog({
  article,
  row,
  setOpen,
  onDone,
  type,
}: DialogProps & { type: "WITHDRAWAL" | "RECEIPT" | "RETURN" | "INITIAL" }) {
  const t = useTranslations();
  const rethrow = useRethrow();
  const book = api.booking.book.useMutation();
  const unit = t(`common.units.${article.unit}`);
  // who took it or brought it back
  const hasPerson = type === "WITHDRAWAL" || type === "RETURN";

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t(`common.bookingTypes.${type}`)}
      description={t("inventory.article.bookDescription", {
        name: article.name,
        warehouse: row.warehouseName,
        quantity: row.quantity,
        unit,
      })}
      submitLabel={t("inventory.article.book")}
      schema={z.object({ quantity, comment, recipient, ticket })}
      defaultValues={{
        quantity: 1,
        comment: "",
        recipient: EMPTY_RECIPIENT,
        ticket: "",
      }}
      onSubmit={async (values) => {
        const result = await book
          .mutateAsync({
            type,
            articleId: article.id,
            warehouseId: row.warehouseId,
            quantity: values.quantity,
            comment: values.comment || null,
            ...(hasPerson && {
              ...recipientPayload(values.recipient),
              ticket: values.ticket || null,
            }),
          })
          .catch(rethrow);
        const message = t("inventory.scan.stockNow", {
          quantity: result.stockAfter,
          unit,
        });
        // the rest of a partial delivery
        const description = result.openOrder
          ? t("inventory.scan.openOrder", { quantity: result.openOrder, unit })
          : undefined;
        if (result.negative) toast.error(message, { description });
        else if (result.belowMinimum) toast.warning(message, { description });
        else toast.success(message, { description });
        onDone();
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          <NumberField
            control={control}
            name="quantity"
            label={t("inventory.scan.quantity")}
            required
            min={1}
            max={QUANTITY_MAX}
          />
          {hasPerson && (
            <>
              <RecipientField
                control={control}
                name="recipient"
                label={t(
                  type === "RETURN"
                    ? "inventory.recipient.returnLabel"
                    : "inventory.recipient.label",
                )}
                description={t("inventory.recipient.hint")}
              />
              <TextField
                control={control}
                name="ticket"
                label={t("inventory.journal.ticket")}
                placeholder={t("inventory.recipient.ticketPlaceholder")}
                maxLength={TICKET_MAX}
              />
            </>
          )}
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

function TransferDialog({ article, row, setOpen, onDone }: DialogProps) {
  const t = useTranslations();
  const rethrow = useRethrow();
  const transfer = api.booking.transfer.useMutation();
  const targets = article.stocks.filter(
    (other) =>
      other.warehouseId !== row.warehouseId &&
      hasWarehouseRole(other.role, WarehouseRole.STAFF),
  );

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("inventory.article.transferTitle")}
      description={t("inventory.article.transferDescription", {
        name: article.name,
        warehouse: row.warehouseName,
      })}
      submitLabel={t("inventory.article.transfer")}
      schema={z.object({
        to: z.string().min(1).transform(Number),
        quantity,
        comment,
      })}
      defaultValues={{
        to: targets.length === 1 ? String(targets[0]!.warehouseId) : "",
        quantity: 1,
        comment: "",
      }}
      onSubmit={async (values) => {
        await transfer
          .mutateAsync({
            articleId: article.id,
            fromWarehouseId: row.warehouseId,
            toWarehouseId: values.to,
            quantity: values.quantity,
            comment: values.comment || null,
          })
          .catch(rethrow);
        toast.success(t("inventory.article.transferred"));
        onDone();
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          <SelectField
            control={control}
            name="to"
            label={t("inventory.article.transferTo")}
            required
            options={targets.map((target) => ({
              value: String(target.warehouseId),
              label: target.warehouseName,
            }))}
            description={
              targets.length === 0
                ? t("inventory.article.noTransferTargets")
                : undefined
            }
          />
          <NumberField
            control={control}
            name="quantity"
            label={t("inventory.scan.quantity")}
            required
            min={1}
            max={QUANTITY_MAX}
          />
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

function AdjustDialog({ article, row, setOpen, onDone }: DialogProps) {
  const t = useTranslations();
  const rethrow = useRethrow();
  const adjust = api.booking.adjust.useMutation();

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("inventory.article.adjustTitle")}
      description={t("inventory.article.adjustDescription", {
        warehouse: row.warehouseName,
        quantity: row.quantity,
        unit: t(`common.units.${article.unit}`),
      })}
      submitLabel={t("common.save")}
      schema={z.object({
        counted: count,
        comment: comment.pipe(z.string().min(1)),
      })}
      defaultValues={{ counted: Math.max(row.quantity, 0), comment: "" }}
      onSubmit={async (values) => {
        await adjust
          .mutateAsync({
            articleId: article.id,
            warehouseId: row.warehouseId,
            counted: values.counted,
            comment: values.comment,
          })
          .catch(rethrow);
        toast.success(t("inventory.article.adjusted"));
        onDone();
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          <NumberField
            control={control}
            name="counted"
            label={t("inventory.article.counted")}
            required
            min={0}
            max={QUANTITY_MAX}
          />
          <TextField
            control={control}
            name="comment"
            label={t("inventory.article.adjustComment")}
            required
            maxLength={COMMENT_MAX}
          />
        </>
      )}
    </FormDialog>
  );
}

function SettingsDialog({ article, row, setOpen, onDone }: DialogProps) {
  const t = useTranslations();
  const rethrow = useRethrow();
  const update = api.stock.updateSettings.useMutation();

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("inventory.article.settingsTitle")}
      description={t("inventory.article.settingsDescription", {
        name: article.name,
        warehouse: row.warehouseName,
      })}
      submitLabel={t("common.save")}
      schema={z
        .object({
          minQuantity: count,
          targetQuantity: count,
          location: z.string().trim().max(VARCHAR_MAX),
        })
        .refine(
          (value) =>
            value.targetQuantity === 0 ||
            value.targetQuantity >= value.minQuantity,
          {
            message: t("inventory.stock.targetBelowMinimum"),
            path: ["targetQuantity"],
          },
        )}
      defaultValues={{
        minQuantity: row.minQuantity,
        targetQuantity: row.targetQuantity,
        location: row.location ?? "",
      }}
      onSubmit={async (values) => {
        await update
          .mutateAsync({
            articleId: article.id,
            warehouseId: row.warehouseId,
            ...values,
          })
          .catch(rethrow);
        onDone();
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          <NumberField
            control={control}
            name="minQuantity"
            label={t("inventory.stock.minQuantity")}
            description={t("inventory.stock.minQuantityHint")}
            required
            min={0}
            max={QUANTITY_MAX}
          />
          <NumberField
            control={control}
            name="targetQuantity"
            label={t("inventory.stock.targetQuantity")}
            description={t("inventory.stock.targetQuantityHint")}
            min={0}
            max={QUANTITY_MAX}
          />
          <TextField
            control={control}
            name="location"
            label={t("inventory.stock.location")}
            placeholder={t("inventory.stock.locationPlaceholder")}
            maxLength={VARCHAR_MAX}
          />
        </>
      )}
    </FormDialog>
  );
}

function OrderedDialog({ article, row, setOpen, onDone }: DialogProps) {
  const t = useTranslations();
  const rethrow = useRethrow();
  const mark = api.stock.markOrdered.useMutation();
  const suggestion = reorderSuggestion(row);

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("inventory.reorder.markTitle")}
      description={t("inventory.reorder.markDescription", {
        name: article.name,
        warehouse: row.warehouseName,
      })}
      submitLabel={t("inventory.reorder.mark")}
      schema={z.object({ quantity: quantity.optional() })}
      defaultValues={{ quantity: suggestion }}
      onSubmit={async (values) => {
        await mark
          .mutateAsync({
            articleId: article.id,
            warehouseId: row.warehouseId,
            quantity: values.quantity ?? null,
          })
          .catch(rethrow);
        onDone();
        setOpen(false);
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
  );
}
