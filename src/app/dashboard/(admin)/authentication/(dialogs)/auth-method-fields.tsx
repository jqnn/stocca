import * as React from "react";
import { useTranslations } from "next-intl";
import { AuthMethodType, SecurityType } from "@prisma/client";
import type { z } from "zod";
import type { FormDialogForm } from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { PasswordField } from "~/components/forms/password-field";
import { NumberField } from "~/components/forms/number-field";
import { SelectField } from "~/components/forms/select-field";
import {
  creatableAuthMethodTypes,
  type createAuthMethodFormSchema,
} from "~/components/forms/schemas";

/** Fields of an LDAP/AD method, for creating and editing one. */
export function AuthMethodFields({
  form: { control, watch },
  editing = false,
}: {
  form: FormDialogForm<
    z.input<typeof createAuthMethodFormSchema>,
    z.output<typeof createAuthMethodFormSchema>
  >;
  /** The type is fixed then, and an empty password keeps the stored one. */
  editing?: boolean;
}) {
  const t = useTranslations();
  const type = watch("type");

  return (
    <>
      {!editing && (
        <SelectField
          control={control}
          name="type"
          label={t("forms.authMethod.type")}
          placeholder={t("forms.authMethod.typePlaceholder")}
          required
          options={creatableAuthMethodTypes.map((value) => ({
            value,
            label: value,
          }))}
        />
      )}
      <TextField
        control={control}
        name="description"
        label={t("forms.authMethod.name")}
        required
        maxLength={1000}
      />
      <TextField
        control={control}
        name="controllers"
        label={t("forms.authMethod.controller")}
        required
        maxLength={1000}
      />
      <TextField
        control={control}
        name="baseDN"
        label={t("forms.authMethod.baseDN")}
        placeholder={"CN=Users,CN=Firma,DC=domain,DC=local"}
        required
        maxLength={1000}
      />

      {type === AuthMethodType.AD && (
        <TextField
          control={control}
          name="accountSuffix"
          label={t("forms.authMethod.suffix")}
          placeholder={"@domain.local"}
          required
          maxLength={1000}
        />
      )}

      {type === AuthMethodType.LDAP && (
        <>
          <TextField
            control={control}
            name="usersDN"
            label={t("forms.authMethod.userDN")}
            required
            maxLength={1000}
          />
          <TextField
            control={control}
            name="uidAttribute"
            label={t("forms.authMethod.uidAttribute")}
            placeholder={"uid"}
            required
          />
        </>
      )}

      <SelectField
        control={control}
        name="securityType"
        label={t("forms.authMethod.securityType")}
        placeholder={t("forms.authMethod.securityTypePlaceholder")}
        required
        options={Object.values(SecurityType).map((value) => ({
          value,
          label: value,
        }))}
      />
      <NumberField
        control={control}
        name="port"
        label={t("forms.authMethod.port")}
        placeholder={"389"}
        required
        min={1}
        max={65535}
      />
      <TextField
        control={control}
        name="userName"
        label={t("forms.authMethod.userName")}
        placeholder={t("forms.authMethod.userNamePlaceholder")}
        required
        autoComplete="off"
        maxLength={256}
      />
      <PasswordField
        control={control}
        name="password"
        label={t("forms.authMethod.password")}
        placeholder={t(
          editing
            ? "forms.authMethod.passwordKept"
            : "forms.authMethod.passwordPlaceholder",
        )}
        description={editing && t("forms.authMethod.passwordKeptHint")}
        required={!editing}
        maxLength={256}
      />
    </>
  );
}
