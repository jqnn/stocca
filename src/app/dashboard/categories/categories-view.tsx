"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import {
  IconCategory,
  IconEdit,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { Role } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { EmptyState } from "~/components/ui/empty-state";
import { ListSkeleton } from "~/components/list-toolbar";
import { FormDialog, FormSubmitError } from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { nameSchema } from "~/components/forms/schemas";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import {
  inventoryErrorMessage,
  showInventoryError,
} from "~/components/inventory/errors";
import { NAME_MAX } from "~/lib/validators/limits";

type Category = RouterOutputs["category"]["list"][number];

export function CategoriesView() {
  const t = useTranslations();
  const utils = api.useUtils();
  const { data: role } = api.user.getRole.useQuery();
  const { data, status } = api.category.list.useQuery();
  const create = api.category.create.useMutation();
  const update = api.category.update.useMutation();
  const remove = api.category.delete.useMutation();
  const canEdit = role !== undefined && role !== Role.USER;

  const [editing, setEditing] = React.useState<Category | "new" | null>(null);
  const [deleting, setDeleting] = React.useState<Category | null>(null);

  return (
    <>
      <PageHeader
        title={t("common.sidebar.categories")}
        description={t("inventory.categories.description")}
        actions={
          canEdit && (
            <Button onClick={() => setEditing("new")}>
              <IconPlus aria-hidden="true" />
              {t("inventory.categories.new")}
            </Button>
          )
        }
      />

      {status === "pending" ? (
        <ListSkeleton />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon={<IconCategory />}
          title={t("inventory.categories.empty")}
          description={t("inventory.categories.emptyHint")}
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {data.map((category) => (
            <li
              key={category.id}
              className="flex items-center gap-3 px-4 py-2.5"
            >
              <span className="min-w-0 flex-1 truncate font-medium">
                {category.name}
              </span>
              <span className="text-muted-foreground text-sm tabular-nums">
                {t("inventory.categories.articles", {
                  count: category.articles,
                })}
              </span>
              {canEdit && (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("common.edit")}
                    title={t("common.edit")}
                    onClick={() => setEditing(category)}
                  >
                    <IconEdit />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("common.delete")}
                    title={
                      category.articles > 0
                        ? t("inventory.errors.CATEGORY_IN_USE")
                        : t("common.delete")
                    }
                    disabled={category.articles > 0}
                    onClick={() => setDeleting(category)}
                  >
                    <IconTrash />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <FormDialog
          open
          setOpen={(open) => !open && setEditing(null)}
          title={t(
            editing === "new"
              ? "inventory.categories.new"
              : "inventory.categories.rename",
          )}
          submitLabel={t(editing === "new" ? "common.create" : "common.save")}
          schema={z.object({ name: nameSchema })}
          defaultValues={{ name: editing === "new" ? "" : editing.name }}
          onSubmit={async (values) => {
            try {
              if (editing === "new") await create.mutateAsync(values);
              else await update.mutateAsync({ ...values, id: editing.id });
            } catch (error) {
              const message = inventoryErrorMessage(t, error);
              if (message) throw new FormSubmitError(message);
              throw error;
            }
            await utils.category.list.invalidate();
            setEditing(null);
          }}
        >
          {({ control }) => (
            <TextField
              control={control}
              name="name"
              label={t("common.name")}
              required
              maxLength={NAME_MAX}
            />
          )}
        </FormDialog>
      )}

      {deleting && (
        <ConfirmDialog
          open
          setOpen={(open) => !open && setDeleting(null)}
          title={t("inventory.categories.deleteTitle", { name: deleting.name })}
          confirmLabel={t("common.delete")}
          destructive
          onConfirm={async () => {
            try {
              await remove.mutateAsync({ id: deleting.id });
            } catch (error) {
              showInventoryError(t, error);
              throw error;
            }
            await utils.category.list.invalidate();
          }}
        />
      )}
    </>
  );
}
