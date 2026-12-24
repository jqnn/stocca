"use client";

import * as React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { z } from "zod";
import { IconPlus, IconWebhook } from "@tabler/icons-react";
import { WebhookFormat } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { EmptyState } from "~/components/ui/empty-state";
import { FormField } from "~/components/ui/form";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { FieldRow } from "~/components/forms/field-row";
import { FormDialog } from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { SelectField } from "~/components/forms/select-field";
import { StatusPill } from "~/components/inventory/format";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import {
  WEBHOOK_EVENTS,
  WEBHOOK_NAME_MAX,
  WEBHOOK_SECRET_MAX,
  WEBHOOK_URL_MAX,
  webhookInput,
} from "~/lib/validators";
import { showInventoryError } from "~/components/inventory/errors";
import { showToast } from "~/lib/utils";

type Webhook = RouterOutputs["webhook"]["list"]["webhooks"][number];

export function WebhooksView() {
  const t = useTranslations();
  const format = useFormatter();
  const utils = api.useUtils();
  const list = api.webhook.list.useQuery();
  const [editing, setEditing] = React.useState<Webhook | "new" | null>(null);
  const [deleting, setDeleting] = React.useState<Webhook | null>(null);
  const [testing, setTesting] = React.useState<number | null>(null);
  // the sidebar warns about failing webhooks
  const refresh = () =>
    Promise.all([
      utils.webhook.list.invalidate(),
      utils.admin.attention.invalidate(),
    ]);
  const test = api.webhook.test.useMutation({
    onSettled: refresh,
  });
  const remove = api.webhook.delete.useMutation({
    onSuccess: refresh,
  });

  const sendTest = async (hook: Webhook) => {
    setTesting(hook.id);
    try {
      const result = await test.mutateAsync({ id: hook.id });
      if (result.error) {
        showToast(t("admin.webhooks.testFailed"), result.error);
      } else {
        showToast(t("admin.webhooks.testSent", { status: result.status ?? 0 }));
      }
    } catch (error) {
      showInventoryError(t, error);
    } finally {
      setTesting(null);
    }
  };

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("admin.webhooks.name")}</TableHead>
      <TableHead>{t("admin.webhooks.format")}</TableHead>
      <TableHead>{t("admin.webhooks.events")}</TableHead>
      <TableHead>{t("admin.webhooks.warehouse")}</TableHead>
      <TableHead>{t("admin.webhooks.lastDelivery")}</TableHead>
      <TableHead />
    </TableRow>
  );

  return (
    <>
      <PageHeader
        title={t("common.sidebar.webhooks")}
        description={t("admin.webhooks.description")}
        actions={
          <Button onClick={() => setEditing("new")} disabled={!list.data}>
            <IconPlus aria-hidden="true" />
            {t("admin.webhooks.new")}
          </Button>
        }
      />

      <DataView
        query={list}
        errorTitle={t("errors.load.webhooks")}
        skeleton={
          <TableSkeleton
            rows={3}
            head={head}
            cells={[
              { width: "w-32", sub: "w-56" },
              { width: "w-24" },
              { width: "w-40" },
              { width: "w-24" },
              { width: "w-28", sub: "w-14" },
              { shape: "button", width: "w-60", align: "right" },
            ]}
          />
        }
        isEmpty={(data) => data.webhooks.length === 0}
        empty={
          <EmptyState
            icon={<IconWebhook />}
            title={t("admin.webhooks.empty")}
            description={t("admin.webhooks.emptyHint")}
            action={
              <Button onClick={() => setEditing("new")}>
                <IconPlus aria-hidden="true" />
                {t("admin.webhooks.new")}
              </Button>
            }
          />
        }
      >
        {(data) => (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>{head}</TableHeader>
              <TableBody>
                {data.webhooks.map((hook) => (
                  <TableRow key={hook.id}>
                    <TableCell className="max-w-72">
                      <div className="flex items-center gap-2 font-medium">
                        <span className="truncate" title={hook.name}>
                          {hook.name}
                        </span>
                        {!hook.active && (
                          <StatusPill tone="muted">
                            {t("admin.webhooks.inactive")}
                          </StatusPill>
                        )}
                      </div>
                      <div
                        className="text-muted-foreground truncate font-mono text-xs"
                        title={hook.url}
                      >
                        {hook.url}
                      </div>
                    </TableCell>
                    <TableCell>
                      {t(`admin.webhooks.formats.${hook.format}`)}
                    </TableCell>
                    <TableCell className="max-w-64 min-w-40 text-xs whitespace-normal">
                      {hook.events
                        .map((event) =>
                          t(`admin.webhooks.eventNames.${eventKey(event)}`),
                        )
                        .join(", ")}
                    </TableCell>
                    <TableCell
                      className="max-w-40 truncate"
                      title={hook.warehouse?.name}
                    >
                      {hook.warehouse?.name ??
                        t("admin.webhooks.allWarehouses")}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {hook.lastDeliveryAt ? (
                        <div className="flex flex-col gap-1">
                          <span className="text-xs">
                            {format.dateTime(hook.lastDeliveryAt, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </span>
                          <span title={hook.lastError ?? undefined}>
                            {hook.lastError ? (
                              <StatusPill tone="danger">
                                {hook.lastStatus
                                  ? `HTTP ${hook.lastStatus}`
                                  : t("admin.webhooks.failed")}
                              </StatusPill>
                            ) : (
                              <StatusPill tone="info">
                                {hook.lastStatus
                                  ? `HTTP ${hook.lastStatus}`
                                  : t("admin.webhooks.delivered")}
                              </StatusPill>
                            )}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">
                          {t("admin.webhooks.never")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          loading={testing === hook.id}
                          disabled={data.demo}
                          title={data.demo ? t("demo.disabled") : undefined}
                          onClick={() => void sendTest(hook)}
                        >
                          {t("admin.webhooks.test")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditing(hook)}
                        >
                          {t("common.edit")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleting(hook)}
                        >
                          {t("common.delete")}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DataView>

      {editing && (
        <WebhookFormDialog
          webhook={editing === "new" ? undefined : editing}
          setOpen={(open) => !open && setEditing(null)}
          onSaved={() => void refresh()}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          setOpen={(open) => !open && setDeleting(null)}
          title={t("admin.webhooks.deleteTitle", { name: deleting.name })}
          description={t("admin.webhooks.deleteDescription")}
          confirmLabel={t("common.delete")}
          destructive
          onConfirm={async () => {
            await remove.mutateAsync({ id: deleting.id });
          }}
        />
      )}
    </>
  );
}

/** Message key of an event ("stock.below_minimum" → "stock_below_minimum"). */
function eventKey(event: string) {
  return event.replace(".", "_") as "booking_created";
}

const ALL = "all";

function WebhookFormDialog({
  webhook,
  setOpen,
  onSaved,
}: {
  webhook?: Webhook;
  setOpen: (open: boolean) => void;
  onSaved: () => void;
}) {
  const t = useTranslations();
  const warehouseList = api.warehouse.list.useQuery({});
  const warehouses = warehouseList.data;
  const create = api.webhook.create.useMutation();
  const update = api.webhook.update.useMutation();

  const schema = webhookInput
    .omit({ warehouseId: true })
    .extend({ warehouse: z.string() });

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t(
        webhook ? "admin.webhooks.editTitle" : "admin.webhooks.newTitle",
      )}
      description={t("admin.webhooks.formDescription")}
      submitLabel={t(webhook ? "common.save" : "common.create")}
      contentClassName="sm:max-w-lg"
      disabledInDemo
      schema={schema}
      defaultValues={{
        name: webhook?.name ?? "",
        url: webhook?.url ?? "",
        format: webhook?.format ?? WebhookFormat.TEAMS,
        secret: webhook?.secret ?? "",
        events: webhook?.events ?? ["stock.below_minimum"],
        warehouse: webhook?.warehouse ? String(webhook.warehouse.id) : ALL,
        active: webhook?.active ?? true,
      }}
      onSubmit={async ({ warehouse, ...values }) => {
        const input = {
          ...values,
          warehouseId: warehouse === ALL ? null : Number(warehouse),
        };
        if (webhook) {
          await update.mutateAsync({ id: webhook.id, ...input });
        } else {
          await create.mutateAsync(input);
        }
        onSaved();
        setOpen(false);
      }}
    >
      {({ control, watch }) => (
        <>
          <TextField
            control={control}
            name="name"
            label={t("admin.webhooks.name")}
            placeholder={t("admin.webhooks.namePlaceholder")}
            required
            maxLength={WEBHOOK_NAME_MAX}
          />
          <SelectField
            control={control}
            name="format"
            label={t("admin.webhooks.format")}
            description={t(`admin.webhooks.formatHints.${watch("format")}`)}
            options={Object.values(WebhookFormat).map((value) => ({
              value,
              label: t(`admin.webhooks.formats.${value}`),
            }))}
          />
          <TextField
            control={control}
            name="url"
            type="url"
            label={t("admin.webhooks.url")}
            placeholder="https://"
            required
            maxLength={WEBHOOK_URL_MAX}
          />
          {watch("format") === WebhookFormat.JSON && (
            <TextField
              control={control}
              name="secret"
              label={t("admin.webhooks.secret")}
              description={t("admin.webhooks.secretHint")}
              maxLength={WEBHOOK_SECRET_MAX}
            />
          )}
          <SelectField
            control={control}
            name="warehouse"
            label={t("admin.webhooks.warehouse")}
            loading={warehouseList.isPending}
            onRetry={
              warehouseList.isLoadingError
                ? () => void warehouseList.refetch()
                : undefined
            }
            options={[
              { value: ALL, label: t("admin.webhooks.allWarehouses") },
              ...(warehouses ?? []).map((warehouse) => ({
                value: String(warehouse.id),
                label: warehouse.name,
              })),
            ]}
          />
          <FormField
            control={control}
            name="events"
            render={({ field }) => (
              <FieldRow label={t("admin.webhooks.events")} required>
                <div className="flex flex-col gap-2">
                  {WEBHOOK_EVENTS.map((event) => {
                    const checked = field.value.includes(event);
                    return (
                      <Label
                        key={event}
                        className="flex items-start gap-2 font-normal"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(next) =>
                            field.onChange(
                              next
                                ? [...field.value, event]
                                : field.value.filter(
                                    (value) => value !== event,
                                  ),
                            )
                          }
                        />
                        <span className="flex flex-col gap-0.5">
                          <span>
                            {t(`admin.webhooks.eventNames.${eventKey(event)}`)}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {t(`admin.webhooks.eventHints.${eventKey(event)}`)}
                          </span>
                        </span>
                      </Label>
                    );
                  })}
                </div>
              </FieldRow>
            )}
          />
          <FormField
            control={control}
            name="active"
            render={({ field }) => (
              <Label className="flex items-center gap-2 font-normal">
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
                {t("admin.webhooks.active")}
              </Label>
            )}
          />
        </>
      )}
    </FormDialog>
  );
}
