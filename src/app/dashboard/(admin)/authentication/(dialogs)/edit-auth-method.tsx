import * as React from "react";
import { useTranslations } from "next-intl";
import { AuthMethodType, SecurityType } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { FormDialog } from "~/components/forms/form-dialog";
import { updateAuthMethodFormSchema } from "~/components/forms/schemas";
import { AuthMethodFields } from "~/app/dashboard/(admin)/authentication/(dialogs)/auth-method-fields";

type AuthMethod = RouterOutputs["authMethod"]["findAll"][number];

/**
 * Changes an LDAP/AD method, above all the password of its service account:
 * once that has expired, nobody can sign in through the directory.
 */
export default function EditAuthenticationMethodDialog({
  method,
  setOpen,
  onSaved,
}: {
  method: AuthMethod;
  setOpen: (open: boolean) => void;
  onSaved: (method: { id: number; description: string }) => void;
}) {
  const t = useTranslations();
  const exists = api.authMethod.exists.useMutation();
  const update = api.authMethod.update.useMutation();
  const schema = React.useMemo(
    () => updateAuthMethodFormSchema(method),
    [method],
  );

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("forms.authMethod.editTitle")}
      description={t("forms.authMethod.editDescription", {
        type: method.type,
      })}
      submitLabel={t("common.save")}
      disabledInDemo
      contentClassName="max-h-[90dvh] overflow-y-auto"
      schema={schema}
      defaultValues={{
        type:
          method.type === AuthMethodType.LDAP
            ? AuthMethodType.LDAP
            : AuthMethodType.AD,
        description: method.description,
        controllers: method.controllers ?? "",
        baseDN: method.baseDN ?? "",
        accountSuffix: method.accountSuffix ?? "",
        usersDN: method.usersDN ?? "",
        uidAttribute: method.uidAttribute ?? "",
        securityType: method.securityType ?? SecurityType.NONE,
        port: method.port ?? 389,
        userName: method.userName ?? "",
        password: "",
      }}
      onSubmit={async (values, form) => {
        if (
          values.description !== method.description &&
          (await exists.mutateAsync({ description: values.description }))
        ) {
          form.setError("description", {
            message: t("forms.authMethod.exists"),
          });
          return;
        }
        onSaved(await update.mutateAsync({ ...values, id: method.id }));
        setOpen(false);
      }}
    >
      {(form) => <AuthMethodFields form={form} editing />}
    </FormDialog>
  );
}
