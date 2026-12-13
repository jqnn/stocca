"use client";

import { useTranslations } from "next-intl";
import { z } from "zod";
import { api } from "~/trpc/react";
import { FormDialog, FormSubmitError } from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { TextareaField } from "~/components/forms/textarea-field";
import { descriptionSchema, nameSchema } from "~/components/forms/schemas";
import { DESCRIPTION_MAX, NAME_MAX } from "~/lib/validators/limits";
import { inventoryErrorMessage } from "~/components/inventory/errors";

/** Creates a warehouse, or edits `warehouse` when given. */
export function WarehouseFormDialog({
  open,
  setOpen,
  warehouse,
  onSaved,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  warehouse?: { id: number; name: string; description: string | null };
  onSaved: (warehouse: { id: number; name: string }) => void;
}) {
  const t = useTranslations();
  const create = api.warehouse.create.useMutation();
  const update = api.warehouse.update.useMutation();

  return (
    <FormDialog
      open={open}
      setOpen={setOpen}
      title={t(
        warehouse
          ? "inventory.warehouses.editTitle"
          : "inventory.warehouses.newTitle",
      )}
      description={
        warehouse ? undefined : t("inventory.warehouses.newDescription")
      }
      submitLabel={t(warehouse ? "common.save" : "common.create")}
      schema={z.object({ name: nameSchema, description: descriptionSchema })}
      defaultValues={{
        name: warehouse?.name ?? "",
        description: warehouse?.description ?? "",
      }}
      onSubmit={async (values) => {
        try {
          const saved = warehouse
            ? await update.mutateAsync({ ...values, id: warehouse.id })
            : await create.mutateAsync(values);
          onSaved(saved);
          setOpen(false);
        } catch (error) {
          const message = inventoryErrorMessage(t, error);
          if (message) throw new FormSubmitError(message);
          throw error;
        }
      }}
    >
      {({ control }) => (
        <>
          <TextField
            control={control}
            name="name"
            label={t("common.name")}
            required
            maxLength={NAME_MAX}
          />
          <TextareaField
            control={control}
            name="description"
            label={t("common.description")}
            maxLength={DESCRIPTION_MAX}
          />
        </>
      )}
    </FormDialog>
  );
}
