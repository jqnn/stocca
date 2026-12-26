"use client";

import * as React from "react";
import Link from "next/link";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Role } from "@prisma/client";
import { api } from "~/trpc/react";
import { Form, VALIDATION_MODE } from "~/components/ui/form";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { DataView } from "~/components/states/data-view";
import { TextSkeleton } from "~/components/states/skeletons";
import { FormAlert } from "~/components/forms/form-alert";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import { describeError } from "~/lib/load-error";
import { createZodErrorMap } from "~/components/forms/error-map";
import {
  BARCODE_PREFIX_MAX,
  LABEL_GRID_MAX,
  LABEL_MM_MAX,
  REVERSAL_WINDOW_MAX_MINUTES,
  AUDIT_RETENTION_MAX_DAYS,
  DIRECTORY_SYNC_INTERVAL_MAX_HOURS,
  DIRECTORY_SYNC_INTERVAL_MIN_HOURS,
  RATE_LIMIT_MAX_PER_MINUTE,
  RECIPIENT_RETENTION_MAX_DAYS,
  RECIPIENT_RETENTION_MIN_DAYS,
  RESERVATION_REMINDER_MAX_DAYS,
  settingsSchema,
  WEB_RATE_LIMIT_MIN_PER_MINUTE,
  type Settings,
} from "~/lib/settings";
import { TICKET_PLACEHOLDER } from "~/lib/ticket-url";
import { URL_MAX } from "~/lib/validators/limits";
import { beautifyRole, showToast } from "~/lib/utils";
import { useDemo } from "~/context/DemoProvider";
import { Panel, Section } from "~/app/dashboard/(admin)/overview/section";
import {
  NumberSetting,
  SelectSetting,
  SwitchSetting,
  TextSetting,
} from "~/app/dashboard/(admin)/settings/setting-fields";
import { DirectorySyncStatus } from "~/app/dashboard/(admin)/settings/directory-sync-status";
import { MailSettings } from "~/app/dashboard/(admin)/settings/mail-settings";
import { AuditRetentionStatus } from "~/app/dashboard/(admin)/settings/audit-retention-status";
import { RecipientRetentionStatus } from "~/app/dashboard/(admin)/settings/recipient-retention-status";
import { DatabaseSettings } from "~/app/dashboard/(admin)/settings/database-settings";

export function SettingsForm() {
  const t = useTranslations();
  const settings = api.settings.get.useQuery();

  return (
    <DataView
      query={settings}
      errorTitle={t("errors.load.settings")}
      skeleton={<SettingsSkeleton />}
    >
      {(data) => <LoadedSettingsForm settings={data} />}
    </DataView>
  );
}

/** The first sections with their real headings; only the values are missing. */
function SettingsSkeleton() {
  const t = useTranslations("admin.settings");
  const setting = (label: string, hint: string) => (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-8">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-muted-foreground mt-0.5 text-sm">{hint}</p>
      </div>
      <Skeleton className="h-9 w-full sm:w-56" />
    </div>
  );
  return (
    <div className="flex flex-col gap-10" aria-busy="true">
      <Section title={t("users.title")} description={t("users.description")}>
        <Panel>
          {setting(t("users.defaultRole"), t("users.defaultRoleHint"))}
        </Panel>
      </Section>
      <Section
        title={t("warehouses.title")}
        description={t("warehouses.description")}
      >
        <Panel>
          {setting(
            t("warehouses.creationRole"),
            t("warehouses.creationRoleHint"),
          )}
        </Panel>
      </Section>
      <Section
        title={t("directory.title")}
        description={t("directory.description")}
      >
        <Panel className="flex flex-col gap-6">
          <TextSkeleton className="w-72" />
          <TextSkeleton className="w-64" />
          <TextSkeleton className="w-56" />
        </Panel>
      </Section>
    </div>
  );
}

function LoadedSettingsForm({ settings }: { settings: Settings }) {
  const t = useTranslations();
  const utils = api.useUtils();
  const errorMap = React.useMemo(() => createZodErrorMap(t), [t]);
  // rate limits cannot be changed on demo instances
  const demo = useDemo() !== null;

  const form = useForm<Settings>({
    ...VALIDATION_MODE,
    resolver: zodResolver(settingsSchema, { error: errorMap }),
    defaultValues: settings,
  });
  const { control } = form;
  const { isDirty, isSubmitting, errors } = form.formState;
  const values = useWatch({ control });

  const update = api.settings.update.useMutation({
    onSuccess: async (saved) => {
      form.reset(saved);
      utils.settings.get.setData(undefined, saved);
      void utils.settings.shared.invalidate();
      await utils.settings.status.invalidate();
      showToast(t("admin.settings.saved"));
    },
    onError: (error) =>
      form.setError("root", {
        message: inventoryErrorMessage(t, error) ?? describeError(t, error),
      }),
  });

  const onSubmit = form.handleSubmit(async (next) => {
    await update.mutateAsync(next).catch(() => undefined);
  });

  const roleOptions = Object.values(Role).map((role) => ({
    value: role,
    label: beautifyRole(t, role),
  }));
  const syncEnabled = values.directorySyncEnabled === true;

  return (
    <Form {...form}>
      <form
        noValidate
        aria-busy={isSubmitting}
        onSubmit={(event) => void onSubmit(event)}
        className="flex flex-col gap-10 pb-4"
      >
        <Section
          title={t("admin.settings.users.title")}
          description={t("admin.settings.users.description")}
        >
          <Panel className="divide-y">
            <SelectSetting
              control={control}
              name="defaultRole"
              label={t("admin.settings.users.defaultRole")}
              description={t("admin.settings.users.defaultRoleHint")}
              options={roleOptions}
            />
          </Panel>
        </Section>

        <Section
          title={t("admin.settings.warehouses.title")}
          description={t("admin.settings.warehouses.description")}
        >
          <Panel>
            <SelectSetting
              control={control}
              name="warehouseCreationRole"
              label={t("admin.settings.warehouses.creationRole")}
              description={t("admin.settings.warehouses.creationRoleHint")}
              options={[
                {
                  value: Role.USER,
                  label: t("admin.settings.warehouses.creationRoles.USER"),
                },
                {
                  value: Role.OPERATOR,
                  label: t("admin.settings.warehouses.creationRoles.OPERATOR"),
                },
                {
                  value: Role.ADMINISTRATOR,
                  label: t(
                    "admin.settings.warehouses.creationRoles.ADMINISTRATOR",
                  ),
                },
              ]}
            />
          </Panel>
        </Section>

        <Section
          title={t("admin.settings.articles.title")}
          description={t("admin.settings.articles.description")}
        >
          <Panel className="divide-y">
            <TextSetting
              control={control}
              name="barcodePrefix"
              label={t("admin.settings.articles.prefix")}
              description={t("admin.settings.articles.prefixHint", {
                example: `${values.barcodePrefix ?? ""}00042`,
              })}
              maxLength={BARCODE_PREFIX_MAX}
              transform={(value) => value.toUpperCase()}
            />
            <NumberSetting
              control={control}
              name="reversalWindowMinutes"
              label={t("admin.settings.articles.reversalWindow")}
              description={t("admin.settings.articles.reversalWindowHint")}
              unit={t("admin.settings.articles.minutes")}
              min={0}
              max={REVERSAL_WINDOW_MAX_MINUTES}
            />
            <TextSetting
              control={control}
              name="ticketUrlTemplate"
              type="url"
              label={t("admin.settings.articles.ticketUrl")}
              description={
                demo
                  ? t("demo.disabled")
                  : t("admin.settings.articles.ticketUrlHint", {
                      placeholder: TICKET_PLACEHOLDER,
                    })
              }
              placeholder={`https://helpdesk.example.com/${TICKET_PLACEHOLDER}`}
              maxLength={URL_MAX}
              disabled={demo}
              className="w-full sm:w-96"
            />
          </Panel>
        </Section>

        <Section
          title={t("admin.settings.labels.title")}
          description={t("admin.settings.labels.description")}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href="/api/labels?test=sheet" target="_blank" rel="noopener">
                  {t("admin.settings.labels.testSheet")}
                </a>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a
                  href="/api/labels?test=single"
                  target="_blank"
                  rel="noopener"
                >
                  {t("admin.settings.labels.testSingle")}
                </a>
              </Button>
            </div>
          }
        >
          <Panel className="divide-y">
            <NumberSetting
              control={control}
              name="labelSheetColumns"
              label={t("admin.settings.labels.columns")}
              unit={t("admin.settings.labels.labels")}
              min={1}
              max={LABEL_GRID_MAX}
            />
            <NumberSetting
              control={control}
              name="labelSheetRows"
              label={t("admin.settings.labels.rows")}
              unit={t("admin.settings.labels.labels")}
              min={1}
              max={LABEL_GRID_MAX}
            />
            {(
              [
                ["labelSheetWidth", "width"],
                ["labelSheetHeight", "height"],
                ["labelSheetMarginTop", "marginTop"],
                ["labelSheetMarginLeft", "marginLeft"],
                ["labelSheetGapX", "gapX"],
                ["labelSheetGapY", "gapY"],
              ] as const
            ).map(([name, label]) => (
              <NumberSetting
                key={name}
                control={control}
                name={name}
                label={t(`admin.settings.labels.${label}`)}
                unit="mm"
                min={0}
                max={LABEL_MM_MAX}
                step={0.1}
              />
            ))}
          </Panel>
          <p className="text-muted-foreground px-1 text-sm">
            {t("admin.settings.labels.singleTitle")}
          </p>
          <Panel className="divide-y">
            <NumberSetting
              control={control}
              name="labelSingleWidth"
              label={t("admin.settings.labels.width")}
              unit="mm"
              min={10}
              max={LABEL_MM_MAX}
              step={0.1}
            />
            <NumberSetting
              control={control}
              name="labelSingleHeight"
              label={t("admin.settings.labels.height")}
              unit="mm"
              min={10}
              max={LABEL_MM_MAX}
              step={0.1}
            />
          </Panel>
        </Section>

        <Section
          title={t("admin.settings.notifications.title")}
          description={t("admin.settings.notifications.description")}
        >
          <Panel className="divide-y">
            <TextSetting
              control={control}
              name="digestTime"
              type="time"
              label={t("admin.settings.notifications.digestTime")}
              description={t("admin.settings.notifications.digestTimeHint")}
            />
            <NumberSetting
              control={control}
              name="reservationReminderDays"
              label={t("admin.settings.notifications.reminderDays")}
              description={t("admin.settings.notifications.reminderDaysHint")}
              unit={t("admin.settings.notifications.daysBefore")}
              min={0}
              max={RESERVATION_REMINDER_MAX_DAYS}
            />
          </Panel>
        </Section>

        <MailSettings />

        <Section
          title={t("admin.settings.directory.title")}
          description={t("admin.settings.directory.description")}
        >
          <Panel className="divide-y">
            <SwitchSetting
              control={control}
              name="directoryAutoProvision"
              label={t("admin.settings.directory.autoProvision")}
              description={t("admin.settings.directory.autoProvisionHint")}
            />
            <SwitchSetting
              control={control}
              name="directorySyncEnabled"
              label={t("admin.settings.directory.syncEnabled")}
              description={t("admin.settings.directory.syncEnabledHint")}
            />
            <NumberSetting
              control={control}
              name="directorySyncIntervalHours"
              label={t("admin.settings.directory.interval")}
              description={t("admin.settings.directory.intervalHint", {
                min: DIRECTORY_SYNC_INTERVAL_MIN_HOURS,
                max: DIRECTORY_SYNC_INTERVAL_MAX_HOURS,
              })}
              unit={t("admin.settings.directory.hours")}
              min={DIRECTORY_SYNC_INTERVAL_MIN_HOURS}
              max={DIRECTORY_SYNC_INTERVAL_MAX_HOURS}
              dimmed={!syncEnabled}
            />
            <SwitchSetting
              control={control}
              name="directorySyncImportUsers"
              label={t("admin.settings.directory.importUsers")}
              description={t("admin.settings.directory.importUsersHint")}
            />
          </Panel>
          <DirectorySyncStatus dirty={isDirty} />
        </Section>

        <Section
          title={t("admin.settings.privacy.title")}
          description={t("admin.settings.privacy.description")}
        >
          <Panel>
            <NumberSetting
              control={control}
              name="recipientRetentionDays"
              label={t("admin.settings.privacy.retention")}
              description={t("admin.settings.privacy.retentionHint", {
                min: RECIPIENT_RETENTION_MIN_DAYS,
              })}
              unit={t("admin.settings.audit.days")}
              min={0}
              max={RECIPIENT_RETENTION_MAX_DAYS}
            />
          </Panel>
          <RecipientRetentionStatus
            days={values.recipientRetentionDays}
            savedDays={settings.recipientRetentionDays}
            dirty={isDirty}
          />
        </Section>

        <Section
          title={t("admin.settings.audit.title")}
          description={t("admin.settings.audit.description")}
        >
          <Panel>
            <NumberSetting
              control={control}
              name="auditRetentionDays"
              label={t("admin.settings.audit.retention")}
              description={t("admin.settings.audit.retentionHint")}
              unit={t("admin.settings.audit.days")}
              min={0}
              max={AUDIT_RETENTION_MAX_DAYS}
            />
          </Panel>
          <AuditRetentionStatus
            retentionDays={settings.auditRetentionDays}
            dirty={isDirty}
          />
        </Section>

        <DatabaseSettings />

        <div id="api" className="scroll-mt-20">
          <Section
            title={t("admin.settings.api.title")}
            description={t("admin.settings.api.description")}
            actions={
              <Button variant="outline" size="sm" asChild>
                <Link href="/dashboard/api-keys">
                  {t("admin.settings.api.keys")}
                </Link>
              </Button>
            }
          >
            <Panel className="divide-y">
              <SwitchSetting
                control={control}
                name="apiEnabled"
                label={t("admin.settings.api.enabled")}
                description={t("admin.settings.api.enabledHint")}
                disabled={demo}
              />
              <NumberSetting
                control={control}
                name="apiRateLimitPerMinute"
                label={t("admin.settings.api.rateLimit")}
                description={t("admin.settings.api.rateLimitHint")}
                unit={t("admin.settings.rateLimit.perMinute")}
                min={0}
                max={RATE_LIMIT_MAX_PER_MINUTE}
                disabled={demo}
                dimmed={values.apiEnabled !== true}
              />
            </Panel>
          </Section>
        </div>

        <Section
          title={t("admin.settings.rateLimit.title")}
          description={t("admin.settings.rateLimit.description")}
        >
          <Panel>
            <NumberSetting
              control={control}
              name="webRateLimitPerMinute"
              label={t("admin.settings.rateLimit.web")}
              description={t("admin.settings.rateLimit.webHint", {
                min: WEB_RATE_LIMIT_MIN_PER_MINUTE,
              })}
              unit={t("admin.settings.rateLimit.perMinute")}
              min={0}
              max={RATE_LIMIT_MAX_PER_MINUTE}
              disabled={demo}
            />
          </Panel>
          <p className="text-muted-foreground px-1 text-sm">
            {demo
              ? t("demo.disabled")
              : t("admin.settings.rateLimit.perInstance")}
          </p>
        </Section>

        <div
          className={
            "bg-background/90 supports-[backdrop-filter]:bg-background/75 sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t px-4 py-3 backdrop-blur lg:-mx-8 lg:px-8"
          }
        >
          {/* this bar is always in view, the top of the long form is not */}
          <div className="w-full empty:hidden">
            {errors.root && <FormAlert message={errors.root.message} />}
          </div>
          <p
            role="status"
            className="text-muted-foreground mr-auto text-sm empty:hidden"
          >
            {isDirty ? t("admin.settings.unsaved") : ""}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || isSubmitting}
            onClick={() => form.reset(settings)}
          >
            {t("admin.settings.discard")}
          </Button>
          <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
            {t("admin.settings.save")}
          </Button>
        </div>
      </form>
    </Form>
  );
}
