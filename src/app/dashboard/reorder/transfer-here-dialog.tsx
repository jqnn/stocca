"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { toast } from "sonner";
import { api, type RouterOutputs } from "~/trpc/react";
import {
  FormDialog,
  type FormDialogForm,
  FormSubmitError,
} from "~/components/forms/form-dialog";
import { NumberField } from "~/components/forms/number-field";
import { SelectField } from "~/components/forms/select-field";
import { TextField } from "~/components/forms/text-field";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import { COMMENT_MAX, QUANTITY_MAX } from "~/lib/validators/limits";

type Row = RouterOutputs["stock"]["reorderList"]["rows"][number];
type Source = Row["transfers"][number];

const schema = z.object({
  from: z.string().min(1).transform(Number),
  quantity: z.number().int().min(1).max(QUANTITY_MAX),
  comment: z.string().trim().max(COMMENT_MAX),
});
type Form = FormDialogForm<z.input<typeof schema>, z.output<typeof schema>>;

/** Fills up an article from a warehouse that has more than it needs. */
export function TransferHereDialog({
  row,
  warehouse,
  setOpen,
  onDone,
}: {
  row: Row;
  /** The warehouse that runs low. */
  warehouse: { id: number; name: string };
  setOpen: (open: boolean) => void;
  onDone: () => Promise<unknown>;
}) {
  const t = useTranslations();
  const transfer = api.booking.transfer.useMutation();
  const sources = row.transfers.filter((source) => source.canTransfer);
  const first = sources[0];

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("inventory.reorder.transferTitle")}
      description={t("inventory.reorder.transferDescription", {
        name: row.article.name,
        warehouse: warehouse.name,
      })}
      submitLabel={t("inventory.article.transfer")}
      schema={schema}
      defaultValues={{
        from: first ? String(first.warehouse.id) : "",
        quantity: first ? suggestedFrom(row, first) : 1,
        comment: "",
      }}
      onSubmit={async (values) => {
        await transfer
          .mutateAsync({
            articleId: row.article.id,
            fromWarehouseId: values.from,
            toWarehouseId: warehouse.id,
            quantity: values.quantity,
            comment: values.comment || null,
          })
          .catch((error: unknown) => {
            const message = inventoryErrorMessage(t, error);
            if (message) throw new FormSubmitError(message);
            throw error;
          });
        toast.success(t("inventory.article.transferred"));
        await onDone();
        setOpen(false);
      }}
    >
      {(form) => <Fields form={form} row={row} sources={sources} />}
    </FormDialog>
  );
}

/** What is missing here, as far as the source can spare it. */
export function suggestedFrom(row: Row, source: Source) {
  return Math.min(row.suggestion, source.surplus);
}

function Fields({
  form,
  row,
  sources,
}: {
  form: Form;
  row: Row;
  sources: Source[];
}) {
  const t = useTranslations();
  const { control, watch, setValue, formState } = form;
  const from = watch("from");
  const source = sources.find((entry) => String(entry.warehouse.id) === from);
  const typed = Boolean(formState.dirtyFields.quantity);
  const suggested = source ? suggestedFrom(row, source) : null;

  // another source can spare another quantity; a typed one stays
  React.useEffect(() => {
    if (suggested !== null && !typed) setValue("quantity", suggested);
  }, [suggested, typed, setValue]);

  return (
    <>
      <SelectField
        control={control}
        name="from"
        label={t("inventory.reorder.transferFrom")}
        required
        options={sources.map(({ warehouse, surplus }) => ({
          value: String(warehouse.id),
          label: t("inventory.reorder.transferSource", {
            warehouse: warehouse.name,
            quantity: surplus,
          }),
        }))}
      />
      <NumberField
        control={control}
        name="quantity"
        label={t("inventory.scan.quantity")}
        description={
          source &&
          t("inventory.reorder.transferHint", {
            quantity: source.surplus,
            unit: t(`common.units.${row.article.unit}`),
            warehouse: source.warehouse.name,
          })
        }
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
  );
}
