"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useNow, useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconRefresh,
} from "@tabler/icons-react";
import { api, type RouterOutputs } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import { DataView } from "~/components/states/data-view";
import { TextSkeleton } from "~/components/states/skeletons";
import { showInventoryError } from "~/components/inventory/errors";
import { showToast } from "~/lib/utils";
import type { DirectorySyncProgress } from "~/lib/settings";
import { Panel, PanelTitle } from "~/app/dashboard/(admin)/overview/section";

/**
 * `useNow` only ticks every minute, so a timestamp written just now can be
 * slightly ahead of it; clamp it so it never reads "in 17 seconds".
 */
export function pastOrNow(iso: string, now: Date) {
  return new Date(Math.min(Date.parse(iso), now.getTime()));
}

type Status = RouterOutputs["settings"]["status"];

/** How often a running sync is asked for its progress. */
const PROGRESS_POLL_MS = 1_500;

/** Last sync result per directory plus the "sync now" action. */
export function DirectorySyncStatus({ dirty }: { dirty: boolean }) {
  const t = useTranslations();
  const status = api.settings.status.useQuery();

  return (
    <DataView
      query={status}
      errorTitle={t("errors.load.syncStatus")}
      errorClassName="bg-card rounded-xl"
      skeleton={
        <Panel className="flex flex-col gap-4">
          <div className="flex h-11.5 flex-col justify-center">
            <PanelTitle>{t("admin.settings.directory.statusTitle")}</PanelTitle>
            <TextSkeleton className="w-56" />
          </div>
        </Panel>
      }
    >
      {(data) => <LoadedSyncStatus status={data} dirty={dirty} />}
    </DataView>
  );
}

function LoadedSyncStatus({
  status,
  dirty,
}: {
  status: Status;
  dirty: boolean;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const utils = api.useUtils();

  const sync = api.settings.syncDirectories.useMutation({
    onSuccess: async (result) => {
      const total = result.methods.length;
      const failed = result.methods.filter((method) => method.error).length;
      if (failed === 0) {
        showToast(t("admin.settings.directory.syncDone"));
      } else if (failed === total) {
        showToast(t("admin.settings.directory.syncFailed", { count: failed }));
      } else {
        showToast(
          t("admin.settings.directory.syncPartial", {
            ok: total - failed,
            total,
            failed,
          }),
          t("admin.settings.directory.syncPartialHint"),
          { duration: 6_000 },
        );
      }
      await Promise.all([
        utils.settings.status.invalidate(),
        utils.user.findAll.invalidate(),
        utils.admin.invalidate(),
      ]);
    },
    onError: (error) => {
      if (error.data?.code === "CONFLICT") {
        showToast(t("admin.settings.directory.syncRunning"));
        return;
      }
      showInventoryError(t, error);
    },
  });

  const last = status.lastSync;
  const running = sync.isPending || status.syncRunning;
  const retrying = sync.isPending ? sync.variables?.authMethodId : undefined;
  api.settings.status.useQuery(undefined, {
    refetchInterval: running ? PROGRESS_POLL_MS : false,
  });

  return (
    <Panel className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <PanelTitle>{t("admin.settings.directory.statusTitle")}</PanelTitle>
          <p
            className="text-muted-foreground mt-0.5 text-sm"
            // the server's "seconds ago" is a moment older than the browser's
            suppressHydrationWarning
          >
            {last ? (
              <>
                {t(
                  last.trigger === "manual"
                    ? "admin.settings.directory.lastManual"
                    : "admin.settings.directory.lastScheduled",
                  {
                    time: format.relativeTime(
                      pastOrNow(last.finishedAt, now),
                      now,
                    ),
                  },
                )}
              </>
            ) : (
              t("admin.settings.directory.never")
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          loading={running && retrying === undefined}
          disabled={running || status.directories === 0}
          onClick={() => sync.mutate(undefined)}
        >
          <IconRefresh aria-hidden="true" />
          {t("admin.settings.directory.syncNow")}
        </Button>
      </div>

      {running && <SyncProgress progress={status.syncProgress} />}

      {status.directories === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t.rich("admin.settings.directory.noDirectories", {
            link: (chunks) => (
              <Link
                href="/dashboard/authentication"
                className="text-foreground underline underline-offset-4"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      ) : (
        last &&
        last.methods.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {last.methods.map((method) => (
              <li
                key={method.authMethodId}
                className="flex items-start gap-3 px-3 py-2.5 text-sm"
              >
                {method.error ? (
                  <IconAlertTriangle
                    className="text-destructive mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <IconCircleCheck
                    className="text-muted-foreground mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">
                    {method.description}
                  </p>
                  <p
                    className={
                      method.error
                        ? "text-destructive text-xs break-words"
                        : "text-muted-foreground text-xs"
                    }
                  >
                    {method.error
                      ? t("admin.settings.directory.error", {
                          message: method.error,
                        })
                      : t("admin.settings.directory.counts", {
                          found: method.found,
                          created: method.created,
                          updated: method.updated,
                          missing: method.missing,
                          skipped: method.skipped,
                        })}
                  </p>
                </div>
                {method.error && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={t("admin.settings.directory.retryLabel", {
                      name: method.description,
                    })}
                    loading={retrying === method.authMethodId}
                    disabled={running}
                    onClick={() =>
                      sync.mutate({ authMethodId: method.authMethodId })
                    }
                  >
                    <IconRefresh aria-hidden="true" />
                    {t("admin.settings.directory.retry")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )
      )}

      <p className="text-muted-foreground text-xs">
        {dirty
          ? t("admin.settings.directory.unsavedHint")
          : t("admin.settings.directory.neverDeletes")}
      </p>
    </Panel>
  );
}

/** What a running sync is doing and how far along it is. */
function SyncProgress({
  progress,
}: {
  progress: DirectorySyncProgress | null;
}) {
  const t = useTranslations("admin.settings.directory");
  if (!progress) {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t("syncing")}
      </p>
    );
  }
  const { current, total, description, users } = progress;
  const share = users && users.total > 0 ? users.done / users.total : 0;

  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <p role="status" className="wrap-anywhere">
        {t("progress", { current, total, name: description })}
      </p>
      <Progress
        value={((current - 1 + share) / total) * 100}
        aria-label={t("syncing")}
      />
      <p className="text-muted-foreground text-xs tabular-nums">
        {users
          ? t("progressUsers", { done: users.done, total: users.total })
          : t("progressReading")}
      </p>
    </div>
  );
}
