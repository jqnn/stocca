"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useFormatter, useTranslations } from "next-intl";
import { IconSend } from "@tabler/icons-react";
import { z } from "zod";
import { api, type RouterOutputs } from "~/trpc/react";
import {
  Form,
  FormControl,
  FormField,
  VALIDATION_MODE,
} from "~/components/ui/form";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { Skeleton } from "~/components/ui/skeleton";
import { DataView } from "~/components/states/data-view";
import { FormAlert } from "~/components/forms/form-alert";
import { describeError } from "~/lib/load-error";
import { TextField } from "~/components/forms/text-field";
import { NumberField } from "~/components/forms/number-field";
import { SelectField } from "~/components/forms/select-field";
import { PasswordField } from "~/components/forms/password-field";
import { createZodErrorMap } from "~/components/forms/error-map";
import { Panel, Section } from "~/app/dashboard/(admin)/overview/section";
import {
  inventoryErrorMessage,
  showInventoryError,
} from "~/components/inventory/errors";
import { showToast } from "~/lib/utils";
import { VARCHAR_MAX } from "~/lib/validators/limits";
import { useDemo } from "~/context/DemoProvider";

type MailData = RouterOutputs["mail"]["get"];

const schema = z
  .object({
    enabled: z.boolean(),
    host: z.string().trim().max(VARCHAR_MAX),
    port: z.number().int().min(1).max(65535),
    security: z.enum(["NONE", "STARTTLS", "TLS"]),
    user: z.string().trim().max(VARCHAR_MAX),
    password: z.string().max(VARCHAR_MAX),
    from: z.string().trim().max(VARCHAR_MAX),
  })
  .superRefine((value, ctx) => {
    if (!value.enabled) return;
    for (const key of ["host", "from"] as const) {
      if (value[key] === "") {
        ctx.addIssue({
          code: "too_small",
          minimum: 1,
          inclusive: true,
          origin: "string",
          path: [key],
        });
      }
    }
  });

export function MailSettings() {
  const t = useTranslations();
  const mail = api.mail.get.useQuery();
  const section = (children: React.ReactNode) => (
    <Section
      title={t("admin.mail.title")}
      description={t("admin.mail.description")}
    >
      {children}
    </Section>
  );
  if (!mail.data) {
    return section(
      <DataView
        query={mail}
        errorTitle={t("errors.load.mail")}
        errorClassName="bg-card rounded-xl"
        skeleton={<Skeleton className="h-96 w-full rounded-xl" />}
      >
        {() => null}
      </DataView>,
    );
  }
  return <LoadedMailSettings data={mail.data} />;
}

function LoadedMailSettings({ data }: { data: MailData }) {
  const t = useTranslations();
  const format = useFormatter();
  const utils = api.useUtils();
  const errorMap = React.useMemo(() => createZodErrorMap(t), [t]);
  const [testTo, setTestTo] = React.useState("");
  // the server sends no mail on demo instances
  const demo = useDemo() !== null;

  const defaults = { ...data.config, password: "" };
  const form = useForm<
    z.input<typeof schema>,
    unknown,
    z.output<typeof schema>
  >({
    ...VALIDATION_MODE,
    resolver: zodResolver(schema, { error: errorMap }),
    defaultValues: defaults,
  });
  const { control } = form;
  const { isDirty, isSubmitting, errors } = form.formState;

  const update = api.mail.update.useMutation();
  const sendTest = api.mail.sendTest.useMutation({
    onSuccess: () => showToast(t("admin.mail.testSent", { to: testTo })),
    onError: (error) => showInventoryError(t, error),
  });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const saved = await update.mutateAsync({
        ...values,
        clearPassword: false,
      });
      form.reset({ ...saved, password: "" });
      await utils.mail.get.invalidate();
      showToast(t("admin.settings.saved"));
    } catch (error) {
      form.setError("root", {
        message: inventoryErrorMessage(t, error) ?? describeError(t, error),
      });
    }
  });

  const last = data.lastDigest;

  return (
    <Section
      title={t("admin.mail.title")}
      description={t("admin.mail.description")}
    >
      {demo && (
        <p className="text-muted-foreground px-1 text-sm">
          {t("demo.disabled")}
        </p>
      )}

      <Form {...form}>
        {/* not a <form>: this section sits inside the main settings form */}
        <fieldset
          disabled={demo}
          className="flex min-w-0 flex-col gap-4 disabled:opacity-60"
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              event.target instanceof HTMLInputElement
            ) {
              event.preventDefault();
              void onSubmit();
            }
          }}
        >
          <div className="empty:hidden">
            {errors.root && <FormAlert message={errors.root.message} />}
          </div>
          <Panel className="flex flex-col gap-4">
            <FormField
              control={control}
              name="enabled"
              render={({ field }) => (
                <label className="flex items-center justify-between gap-4 text-sm font-medium">
                  {t("admin.mail.enabled")}
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </label>
              )}
            />
            <div className="grid items-start gap-4 sm:grid-cols-[1fr_8rem_12rem]">
              <TextField
                control={control}
                name="host"
                label={t("admin.mail.host")}
                placeholder="smtp.example.com"
                maxLength={VARCHAR_MAX}
              />
              <NumberField
                control={control}
                name="port"
                label={t("admin.mail.port")}
                min={1}
                max={65535}
              />
              <SelectField
                control={control}
                name="security"
                label={t("admin.mail.security")}
                options={[
                  { value: "STARTTLS", label: "STARTTLS" },
                  { value: "TLS", label: "TLS" },
                  { value: "NONE", label: t("admin.mail.none") },
                ]}
              />
            </div>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <TextField
                control={control}
                name="user"
                label={t("admin.mail.user")}
                description={t("admin.mail.userHint")}
                autoComplete="off"
                maxLength={VARCHAR_MAX}
              />
              <PasswordField
                control={control}
                name="password"
                label={t("admin.mail.password")}
                description={
                  data.config.hasPassword
                    ? t("admin.mail.passwordKeep")
                    : undefined
                }
                maxLength={VARCHAR_MAX}
              />
            </div>
            <TextField
              control={control}
              name="from"
              label={t("admin.mail.from")}
              placeholder="stocca <stocca@example.com>"
              maxLength={VARCHAR_MAX}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={!isDirty || isSubmitting}
                onClick={() => form.reset(defaults)}
              >
                {t("admin.settings.discard")}
              </Button>
              <Button
                type="button"
                loading={isSubmitting}
                disabled={!isDirty}
                onClick={() => void onSubmit()}
              >
                {t("admin.settings.save")}
              </Button>
            </div>
          </Panel>
        </fieldset>
      </Form>

      <Panel className="flex flex-col gap-3">
        <FieldRowless label={t("admin.mail.test")}>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="email"
              value={testTo}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
              onChange={(event) => setTestTo(event.target.value)}
              placeholder={t("admin.mail.testPlaceholder")}
              aria-label={t("admin.mail.test")}
              disabled={demo}
              className="sm:max-w-xs"
            />
            <Button
              type="button"
              variant="outline"
              loading={sendTest.isPending}
              disabled={demo || !testTo.includes("@") || isDirty}
              onClick={() => sendTest.mutate({ to: testTo })}
            >
              <IconSend aria-hidden="true" />
              {t("admin.mail.sendTest")}
            </Button>
          </div>
        </FieldRowless>
        <p className="text-muted-foreground text-sm">
          {last
            ? t("admin.mail.lastDigest", {
                date: format.dateTime(new Date(last.at), {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
                sent: last.sent,
                failed: last.failed,
              })
            : t("admin.mail.noDigestYet")}
        </p>
      </Panel>
    </Section>
  );
}

function FieldRowless({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </div>
  );
}
