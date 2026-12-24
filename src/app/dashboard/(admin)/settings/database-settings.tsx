"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useNow, useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleDashed,
  IconDatabaseImport,
  IconHelpCircle,
  IconShieldCheck,
} from "@tabler/icons-react";
import { api, type RouterOutputs } from "~/trpc/react";
import { cn, showToast } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { DataView } from "~/components/states/data-view";
import { showInventoryError } from "~/components/inventory/errors";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import {
  Panel,
  PanelTitle,
  Section,
} from "~/app/dashboard/(admin)/overview/section";
import { pastOrNow } from "~/app/dashboard/(admin)/settings/directory-sync-status";

type Inspection = RouterOutputs["database"]["status"]["inspection"];
type Migration = Extract<
  Inspection,
  { state: "managed" }
>["migrations"][number];
type CheckResult = RouterOutputs["database"]["check"];
type MigrateResult = RouterOutputs["database"]["migrate"];

const STATE_ICONS = {
  applied: IconCircleCheck,
  pending: IconCircleDashed,
  failed: IconAlertTriangle,
  modified: IconAlertTriangle,
  unknown: IconHelpCircle,
} as const;

/**
 * Database section of the admin settings: migration history, the integrity
 * check (`prisma migrate diff`) and applying pending migrations.
 */
export function DatabaseSettings() {
  const t = useTranslations();
  const utils = api.useUtils();
  const router = useRouter();
  const status = api.database.status.useQuery();
  const { data } = status;
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [check, setCheck] = React.useState<CheckResult | null>(null);
  const [run, setRun] = React.useState<MigrateResult | null>(null);

  const onError = (error: { data?: { code?: string } | null }) => {
    if (error.data?.code === "CONFLICT") {
      showToast(t("admin.settings.database.busy"));
    } else if (error.data?.code === "PRECONDITION_FAILED") {
      showToast(
        t("errors.actionFailed"),
        t("admin.settings.database.cliMissing"),
      );
    } else {
      showInventoryError(t, error);
    }
  };

  const checkMutation = api.database.check.useMutation({
    onSuccess: (result) => {
      setCheck(result);
      utils.database.status.setData(undefined, (old) =>
        old ? { ...old, inspection: result.inspection } : old,
      );
    },
    onError,
  });

  const migrate = api.database.migrate.useMutation({
    onSuccess: async (result) => {
      setRun(result);
      // the drift check describes the schema before the migration
      setCheck(null);
      showToast(
        result.ok
          ? t("admin.settings.database.migrated", {
              count: result.applied.length,
            })
          : t("admin.settings.database.migrateFailed"),
      );
      await Promise.all([
        utils.database.status.invalidate(),
        utils.admin.auditLog.invalidate(),
      ]);
      // updates the hint in the sidebar
      router.refresh();
    },
    onError,
  });

  if (!data) {
    return (
      <Section
        title={t("admin.settings.database.title")}
        description={t("admin.settings.database.description")}
      >
        <DataView
          query={status}
          errorTitle={t("errors.load.database")}
          errorClassName="bg-card rounded-xl"
          skeleton={<Skeleton className="h-48 w-full rounded-xl" />}
        >
          {() => null}
        </DataView>
      </Section>
    );
  }

  const { inspection } = data;
  const migrations =
    inspection.state === "managed" ? inspection.migrations : [];
  const count = (state: Migration["state"]) =>
    migrations.filter((migration) => migration.state === state).length;
  const pending = count("pending");
  const failed = count("failed");
  const busy = checkMutation.isPending || migrate.isPending || data.busy;

  return (
    <div id="database" className="scroll-mt-20">
      <Section
        title={t("admin.settings.database.title")}
        description={t("admin.settings.database.description")}
        actions={
          <Button
            type="button"
            variant="outline"
            loading={checkMutation.isPending}
            disabled={busy || inspection.state !== "managed"}
            onClick={() => checkMutation.mutate()}
          >
            <IconShieldCheck aria-hidden="true" />
            {t("admin.settings.database.check")}
          </Button>
        }
      >
        <Panel className="flex flex-col gap-4">
          <Summary
            inspection={inspection}
            pending={pending}
            failed={failed}
            modified={count("modified")}
            unknown={count("unknown")}
            action={
              pending > 0 && failed === 0 ? (
                <Button
                  type="button"
                  loading={migrate.isPending}
                  disabled={busy}
                  onClick={() => setConfirmOpen(true)}
                >
                  <IconDatabaseImport aria-hidden="true" />
                  {t("admin.settings.database.apply", { count: pending })}
                </Button>
              ) : null
            }
          />

          {migrations.length > 0 && <MigrationList migrations={migrations} />}

          {run && !run.ok && (
            <Output
              title={t("admin.settings.database.migrateFailed")}
              output={run.output}
              open
            />
          )}
          {run?.ok && run.output && (
            <Output
              title={t("admin.settings.database.migrateOutput")}
              output={run.output}
            />
          )}
        </Panel>

        {check && <CheckReport check={check} />}

        <ConfirmDialog
          open={confirmOpen}
          setOpen={setConfirmOpen}
          title={t("admin.settings.database.confirmTitle", { count: pending })}
          description={t("admin.settings.database.confirmDescription")}
          confirmLabel={t("admin.settings.database.confirm")}
          onConfirm={async () => {
            // `onError` explains failures; the page shows the output
            await migrate.mutateAsync().catch(() => undefined);
          }}
        />
      </Section>
    </div>
  );
}

function Summary({
  inspection,
  pending,
  failed,
  modified,
  unknown,
  action,
}: {
  inspection: Inspection;
  pending: number;
  failed: number;
  modified: number;
  unknown: number;
  action: React.ReactNode;
}) {
  const t = useTranslations("admin.settings.database");

  let tone: "ok" | "warn" | "error" = "ok";
  let title: string;
  const hints: string[] = [];

  if (inspection.state !== "managed") {
    tone = "error";
    title =
      inspection.state === "unreachable"
        ? t("unreachable", { code: inspection.code ?? "–" })
        : t("unmanaged");
  } else if (failed > 0) {
    tone = "error";
    title = t("failed", { count: failed });
    hints.push(t("failedHint"));
  } else if (pending > 0) {
    tone = "warn";
    title = t("pending", { count: pending });
    hints.push(t("pendingHint"));
  } else {
    title = t("current");
  }
  if (inspection.state === "managed") {
    if (modified > 0) {
      tone = tone === "ok" ? "warn" : tone;
      hints.push(t("modifiedHint", { count: modified }));
    }
    if (unknown > 0) {
      tone = tone === "ok" ? "warn" : tone;
      hints.push(t("unknownHint", { count: unknown }));
    }
  }

  const Icon = tone === "ok" ? IconCircleCheck : IconAlertTriangle;

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 basis-64 gap-3">
        <Icon
          className={cn(
            "mt-0.5 size-5 shrink-0",
            tone === "ok" && "text-primary",
            tone === "warn" && "text-amber-600 dark:text-amber-400",
            tone === "error" && "text-destructive",
          )}
          aria-hidden="true"
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <PanelTitle>{title}</PanelTitle>
          {hints.map((hint) => (
            <p key={hint} className="text-muted-foreground text-sm text-pretty">
              {hint}
            </p>
          ))}
        </div>
      </div>
      {action}
    </div>
  );
}

function MigrationList({ migrations }: { migrations: Migration[] }) {
  const t = useTranslations("admin.settings.database");
  const format = useFormatter();

  return (
    <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
      {migrations.map((migration) => {
        const Icon = STATE_ICONS[migration.state];
        return (
          <li
            key={migration.name}
            className="flex items-center gap-3 px-3 py-2 text-sm"
          >
            <Icon
              className={cn(
                "size-4 shrink-0",
                migration.state === "applied" && "text-muted-foreground",
                migration.state === "pending" &&
                  "text-amber-600 dark:text-amber-400",
                (migration.state === "failed" ||
                  migration.state === "modified") &&
                  "text-destructive",
                migration.state === "unknown" && "text-muted-foreground",
              )}
              aria-hidden="true"
            />
            <code className="min-w-0 flex-1 truncate font-mono text-xs">
              {migration.name}
            </code>
            <span className="text-muted-foreground shrink-0 text-xs">
              {migration.state === "applied" && migration.appliedAt
                ? format.dateTime(migration.appliedAt, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })
                : t(`states.${migration.state}`)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function CheckReport({ check }: { check: CheckResult }) {
  const t = useTranslations("admin.settings.database");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { drift } = check;

  const ok = drift.state === "inSync";
  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex gap-3">
        {ok ? (
          <IconCircleCheck
            className="text-primary mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          />
        ) : (
          <IconAlertTriangle
            className="text-destructive mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          />
        )}
        <div className="flex min-w-0 flex-col gap-0.5">
          <PanelTitle>
            {drift.state === "inSync"
              ? t("inSync")
              : drift.state === "drift"
                ? t("drift")
                : t("checkFailed")}
          </PanelTitle>
          <p className="text-muted-foreground text-sm text-pretty">
            {drift.state === "inSync"
              ? t("inSyncHint")
              : drift.state === "drift"
                ? t("driftHint")
                : t("checkFailedHint")}
          </p>
          <p className="text-muted-foreground text-xs">
            {t("checkedAt", {
              time: format.relativeTime(
                pastOrNow(check.checkedAt.toISOString(), now),
                now,
              ),
            })}
          </p>
        </div>
      </div>
      {drift.state === "drift" && (
        <Output title={t("differences")} output={drift.summary} open />
      )}
      {drift.state === "error" && drift.output && (
        <Output title={t("output")} output={drift.output} />
      )}
    </Panel>
  );
}

function Output({
  title,
  output,
  open,
}: {
  title: string;
  output: string;
  open?: boolean;
}) {
  return (
    <details open={open} className="text-sm">
      <summary className="text-muted-foreground hover:text-foreground cursor-pointer select-none">
        {title}
      </summary>
      <pre className="bg-muted mt-2 max-h-72 overflow-auto rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
        {output}
      </pre>
    </details>
  );
}
