import * as React from "react";
import { useTranslations } from "next-intl";
import { type AuthMethod, AuthMethodType, SecurityType } from "@prisma/client";
import { api } from "~/trpc/react";
import { completeCreate, FormDialog } from "~/components/forms/form-dialog";
import { createAuthMethodFormSchema } from "~/components/forms/schemas";
import { AuthMethodFields } from "~/app/dashboard/(admin)/authentication/(dialogs)/auth-method-fields";

export default function CreateAuthenticationMethodDialog({
  open,
  setOpen,
  onCreate,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onCreate?: (authMethod: Omit<AuthMethod, "password">) => void | null;
}) {
  const t = useTranslations();
  const existsMutation = api.authMethod.exists.useMutation();
  const createMutation = api.authMethod.create.useMutation();

  return (
    <FormDialog
      open={open}
      setOpen={setOpen}
      title={t("forms.authMethod.title")}
      description={t("forms.authMethod.description")}
      submitLabel={t("common.create")}
      // directory methods cannot be added on demo instances
      disabledInDemo
      schema={createAuthMethodFormSchema}
      defaultValues={{
        type: AuthMethodType.AD,
        description: "",
        controllers: "",
        baseDN: "",
        accountSuffix: "",
        usersDN: "",
        uidAttribute: "",
        securityType: SecurityType.TLS,
        userName: "",
        password: "",
      }}
      onSubmit={async (values, form) => {
        const exists = await existsMutation.mutateAsync({
          description: values.description,
        });
        if (exists) {
          form.setError("description", {
            message: t("forms.authMethod.exists"),
          });
          return;
        }

        const authMethod = await createMutation.mutateAsync(values);
        completeCreate(authMethod, setOpen, onCreate);
      }}
    >
      {(form) => <AuthMethodFields form={form} />}
    </FormDialog>
  );
}
