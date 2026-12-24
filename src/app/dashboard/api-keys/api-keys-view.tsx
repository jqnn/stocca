"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { z } from "zod";
import { IconCopy, IconKey, IconPlus } from "@tabler/icons-react";
import { api, type RouterOutputs } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { FormDialog } from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { SelectField } from "~/components/forms/select-field";
import { StatusPill } from "~/components/inventory/format";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { API_KEY_NAME_MAX } from "~/lib/validators";
import { showErrorToast, showToast } from "~/lib/utils";

type ApiKeyRow = RouterOutputs["apiKey"]["list"]["keys"][number];

export function ApiKeysView({ baseUrl }: { baseUrl: string }) {
  const t = useTranslations();
  const format = useFormatter();
  const [all, setAll] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [created, setCreated] = React.useState<string | null>(null);
  const [revoking, setRevoking] = React.useState<ApiKeyRow | null>(null);
  const utils = api.useUtils();
  const list = api.apiKey.list.useQuery(
    { all },
    { placeholderData: (previous) => previous },
  );
  const { data } = list;
  const revoke = api.apiKey.revoke.useMutation({
    onSuccess: () => utils.apiKey.list.invalidate(),
  });

  const now = Date.now();
  const stateOf = (key: ApiKeyRow) =>
    key.revokedAt
      ? "revoked"
      : key.expiresAt && key.expiresAt.getTime() <= now
        ? "expired"
        : "active";
  const dateTime = (value: Date) =>
    format.dateTime(value, { dateStyle: "medium", timeStyle: "short" });

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("admin.apiKeys.name")}</TableHead>
      <TableHead>{t("admin.apiKeys.key")}</TableHead>
      {all && <TableHead>{t("admin.apiKeys.owner")}</TableHead>}
      <TableHead>{t("admin.apiKeys.access")}</TableHead>
      <TableHead>{t("admin.apiKeys.created")}</TableHead>
      <TableHead>{t("admin.apiKeys.lastUsed")}</TableHead>
      <TableHead>{t("admin.apiKeys.expires")}</TableHead>
      <TableHead />
    </TableRow>
  );

  return (
    <>
      <PageHeader
        title={t("common.sidebar.apiKeys")}
        description={t("admin.apiKeys.description")}
        actions={
          <Button onClick={() => setCreateOpen(true)} disabled={!data}>
            <IconPlus aria-hidden="true" />
            {t("admin.apiKeys.new")}
          </Button>
        }
      />

      {data && (
        <div className="mb-6 flex flex-col gap-3">
          {!data.enabled && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              {t("admin.apiKeys.disabled")}{" "}
              {data.isAdmin && (
                <Link
                  href="/dashboard/settings#api"
                  className="font-medium underline"
                >
                  {t("admin.apiKeys.openSettings")}
                </Link>
              )}
            </div>
          )}
          <div className="bg-muted/50 rounded-lg border p-3 text-sm">
            <p className="text-muted-foreground mb-2">
              {t("admin.apiKeys.usage", {
                limit: data.rateLimit,
              })}
            </p>
            <pre className="bg-background overflow-x-auto rounded-md border p-2 font-mono text-xs">
              {`curl -H "Authorization: Bearer stk_…" ${baseUrl}/articles`}
            </pre>
          </div>
        </div>
      )}

      {data?.isAdmin && (
        <div className="mb-4 flex justify-end">
          <Label className="h-9 gap-2 text-sm font-normal">
            <Switch checked={all} onCheckedChange={setAll} />
            {t("admin.apiKeys.showAll")}
          </Label>
        </div>
      )}

      <DataView
        query={list}
        errorTitle={t("errors.load.apiKeys")}
        skeleton={
          <TableSkeleton
            rows={3}
            head={head}
            cells={[
              { width: "w-32" },
              { width: "w-24" },
              ...(all ? [{ width: "w-24" }] : []),
              { width: "w-20" },
              { width: "w-28" },
              { width: "w-28" },
              { width: "w-28" },
              { shape: "button", width: "w-20", align: "right" },
            ]}
          />
        }
        isEmpty={({ keys }) => keys.length === 0}
        empty={
          <EmptyState
            icon={<IconKey />}
            title={t("admin.apiKeys.empty")}
            description={t("admin.apiKeys.emptyHint")}
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <IconPlus aria-hidden="true" />
                {t("admin.apiKeys.new")}
              </Button>
            }
          />
        }
      >
        {({ keys }) => (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>{head}</TableHeader>
              <TableBody>
                {keys.map((key) => {
                  const state = stateOf(key);
                  return (
                    <TableRow
                      key={key.id}
                      className={state === "active" ? undefined : "opacity-60"}
                    >
                      <TableCell
                        className="max-w-60 truncate font-medium"
                        title={key.name}
                      >
                        {key.name}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {key.prefix}…
                      </TableCell>
                      {all && (
                        <TableCell className="max-w-48 truncate">
                          {key.user.displayName ?? key.user.userName}
                        </TableCell>
                      )}
                      <TableCell>
                        {key.readOnly
                          ? t("admin.apiKeys.readOnly")
                          : t("admin.apiKeys.readWrite")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {dateTime(key.createdAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {key.lastUsedAt
                          ? dateTime(key.lastUsedAt)
                          : t("admin.apiKeys.never")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {key.expiresAt
                          ? dateTime(key.expiresAt)
                          : t("admin.apiKeys.noExpiry")}
                      </TableCell>
                      <TableCell className="text-right">
                        {state === "active" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setRevoking(key)}
                          >
                            {t("admin.apiKeys.revoke")}
                          </Button>
                        ) : (
                          <StatusPill tone="muted">
                            {t(`admin.apiKeys.states.${state}`)}
                          </StatusPill>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </DataView>

      {createOpen && (
        <CreateApiKeyDialog
          setOpen={setCreateOpen}
          onCreated={(key) => {
            setCreated(key);
            void utils.apiKey.list.invalidate();
          }}
        />
      )}
      {created && (
        <CreatedKeyDialog value={created} onClose={() => setCreated(null)} />
      )}
      {revoking && (
        <ConfirmDialog
          open
          setOpen={(open) => !open && setRevoking(null)}
          title={t("admin.apiKeys.revokeTitle", { name: revoking.name })}
          description={t("admin.apiKeys.revokeDescription")}
          confirmLabel={t("admin.apiKeys.revoke")}
          destructive
          onConfirm={async () => {
            await revoke.mutateAsync({ id: revoking.id });
            showToast(t("admin.apiKeys.revoked"));
          }}
        />
      )}
    </>
  );
}

function CreateApiKeyDialog({
  setOpen,
  onCreated,
}: {
  setOpen: (open: boolean) => void;
  onCreated: (key: string) => void;
}) {
  const t = useTranslations();
  const create = api.apiKey.create.useMutation();

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("admin.apiKeys.newTitle")}
      description={t("admin.apiKeys.newDescription")}
      submitLabel={t("common.create")}
      disabledInDemo
      schema={z.object({
        name: z.string().trim().min(1).max(API_KEY_NAME_MAX),
        access: z.enum(["readWrite", "readOnly"]),
        expires: z.enum(["0", "30", "90", "365"]),
      })}
      defaultValues={{ name: "", access: "readWrite", expires: "0" }}
      onSubmit={async (values) => {
        const created = await create.mutateAsync({
          name: values.name,
          readOnly: values.access === "readOnly",
          expiresInDays: Number(values.expires),
        });
        onCreated(created.key);
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          <TextField
            control={control}
            name="name"
            label={t("admin.apiKeys.name")}
            placeholder={t("admin.apiKeys.namePlaceholder")}
            required
            maxLength={API_KEY_NAME_MAX}
          />
          <SelectField
            control={control}
            name="access"
            label={t("admin.apiKeys.access")}
            description={t("admin.apiKeys.accessHint")}
            options={[
              { value: "readWrite", label: t("admin.apiKeys.readWrite") },
              { value: "readOnly", label: t("admin.apiKeys.readOnly") },
            ]}
          />
          <SelectField
            control={control}
            name="expires"
            label={t("admin.apiKeys.expires")}
            options={[
              { value: "0", label: t("admin.apiKeys.noExpiry") },
              ...[30, 90, 365].map((days) => ({
                value: String(days),
                label: t("admin.apiKeys.days", { days }),
              })),
            ]}
          />
        </>
      )}
    </FormDialog>
  );
}

function CreatedKeyDialog({
  value,
  onClose,
}: {
  value: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(t("admin.apiKeys.copied"));
    } catch {
      showErrorToast(t);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("admin.apiKeys.createdTitle")}</DialogTitle>
          <DialogDescription>
            {t("admin.apiKeys.createdDescription")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input
            readOnly
            value={value}
            className="font-mono text-xs"
            onFocus={(event) => event.currentTarget.select()}
            aria-label={t("admin.apiKeys.key")}
          />
          <Button
            variant="outline"
            onClick={() => void copy()}
            aria-label={t("admin.apiKeys.copy")}
          >
            <IconCopy aria-hidden="true" />
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>{t("admin.apiKeys.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
