import * as React from "react";
import { useTranslations } from "next-intl";
import { api } from "~/trpc/react";
import { FormDialog } from "~/components/forms/form-dialog";
import { PasswordField } from "~/components/forms/password-field";
import { resetPasswordFormSchema } from "~/components/forms/schemas";
import { PASSWORD_MAX } from "~/lib/validators/limits";
import { showToast } from "~/lib/utils";

/** Lets an admin give a local user a new password. */
export default function ResetPasswordDialog({
  user,
  setOpen,
}: {
  user: { id: number; userName: string };
  setOpen: (open: boolean) => void;
}) {
  const t = useTranslations();
  const reset = api.user.resetPassword.useMutation();

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("forms.resetPassword.title")}
      description={t("forms.resetPassword.description", {
        user: user.userName,
      })}
      submitLabel={t("forms.resetPassword.submit")}
      schema={resetPasswordFormSchema}
      defaultValues={{ password: "" }}
      onSubmit={async ({ password }) => {
        await reset.mutateAsync({ id: user.id, password });
        showToast(
          t("user.passwordReset.title"),
          t("user.passwordReset.message", { user: user.userName }),
          { duration: 6_000 },
        );
        setOpen(false);
      }}
    >
      {({ control }) => (
        <PasswordField
          control={control}
          name="password"
          label={t("forms.resetPassword.password")}
          description={t("forms.user.passwordHint")}
          required
          maxLength={PASSWORD_MAX}
        />
      )}
    </FormDialog>
  );
}
