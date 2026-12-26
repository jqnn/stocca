"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { api } from "~/trpc/react";
import { FormDialog } from "~/components/forms/form-dialog";
import { PasswordField } from "~/components/forms/password-field";
import { passwordSchema } from "~/components/forms/schemas";
import { inventoryErrorOf } from "~/lib/inventory-errors";
import { PASSWORD_MAX } from "~/lib/validators/limits";
import { showToast } from "~/lib/utils";

/** Changes the password of the signed-in user (local accounts only). */
export function ChangePasswordDialog({
  userName,
  setOpen,
}: {
  userName: string;
  setOpen: (open: boolean) => void;
}) {
  const t = useTranslations();
  const change = api.profile.changePassword.useMutation();

  const schema = React.useMemo(
    () =>
      z
        .object({
          currentPassword: z.string().min(1),
          newPassword: passwordSchema,
          repeated: z.string(),
        })
        .refine((value) => value.newPassword !== value.currentPassword, {
          path: ["newPassword"],
          message: t("forms.changePassword.same"),
        })
        .refine((value) => value.newPassword === value.repeated, {
          path: ["repeated"],
          message: t("setup.admin.passwordMismatch"),
        }),
    [t],
  );

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("forms.changePassword.title")}
      description={t("forms.changePassword.description")}
      submitLabel={t("forms.changePassword.submit")}
      disabledInDemo
      schema={schema}
      defaultValues={{ currentPassword: "", newPassword: "", repeated: "" }}
      onSubmit={async ({ currentPassword, newPassword }, form) => {
        try {
          await change.mutateAsync({ currentPassword, newPassword });
        } catch (error) {
          if (inventoryErrorOf(error) !== "WRONG_PASSWORD") throw error;
          form.setError(
            "currentPassword",
            { message: t("inventory.errors.WRONG_PASSWORD") },
            { shouldFocus: true },
          );
          return;
        }
        showToast(
          t("forms.changePassword.done"),
          t("forms.changePassword.doneHint"),
          { duration: 6_000 },
        );
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          {/* tells password managers which account this is about */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            value={userName}
            readOnly
            hidden
          />
          <PasswordField
            control={control}
            name="currentPassword"
            label={t("forms.changePassword.current")}
            autoComplete="current-password"
            required
          />
          <PasswordField
            control={control}
            name="newPassword"
            label={t("forms.changePassword.new")}
            description={t("forms.user.passwordHint")}
            required
            maxLength={PASSWORD_MAX}
          />
          <PasswordField
            control={control}
            name="repeated"
            label={t("forms.changePassword.repeat")}
            required
            maxLength={PASSWORD_MAX}
          />
        </>
      )}
    </FormDialog>
  );
}
