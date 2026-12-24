"use client";

import * as React from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { IconTrash } from "@tabler/icons-react";
import { api } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { showInventoryError } from "~/components/inventory/errors";
import { ErrorState } from "~/components/states/error-state";
import { TextSkeleton } from "~/components/states/skeletons";
import { showToast } from "~/lib/utils";
import { pastOrNow } from "~/app/dashboard/(admin)/settings/directory-sync-status";

/** Oldest audit entry, last cleanup and a "clean up now" action. */
export function AuditRetentionStatus({
  retentionDays,
  dirty,
}: {
  /** The saved retention; the button applies it, not unsaved input. */
  retentionDays: number;
  dirty: boolean;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const utils = api.useUtils();
  const query = api.settings.status.useQuery();
  const status = query.data;

  const prune = api.settings.pruneAuditLog.useMutation({
    onSuccess: async ({ deleted }) => {
      showToast(t("admin.settings.audit.pruned", { count: deleted }));
      await Promise.all([
        utils.settings.status.invalidate(),
        utils.admin.auditLog.invalidate(),
      ]);
    },
    onError: (error) => showInventoryError(t, error),
  });

  if (!status) {
    return query.error ? (
      <ErrorState
        title={t("errors.load.auditStatus")}
        error={query.error}
        onRetry={() => void query.refetch()}
        className="py-6"
      />
    ) : (
      <div className="flex h-9 items-center px-1" aria-busy="true">
        <TextSkeleton className="w-56" />
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-1">
      <div className="text-muted-foreground flex flex-col gap-0.5 text-sm">
        <span>
          {status.oldestAuditEntry
            ? t("admin.settings.audit.oldest", {
                date: format.dateTime(status.oldestAuditEntry, {
                  dateStyle: "medium",
                }),
              })
            : t("admin.settings.audit.empty")}
        </span>
        {status.lastPrune && (
          <span
            className="text-xs"
            // the server's "seconds ago" is a moment older than the browser's
            suppressHydrationWarning
          >
            {t("admin.settings.audit.lastPrune", {
              time: format.relativeTime(
                pastOrNow(status.lastPrune.at, now),
                now,
              ),
              count: status.lastPrune.deleted,
            })}
          </span>
        )}
      </div>
      {retentionDays > 0 && (
        <Button
          type="button"
          variant="outline"
          loading={prune.isPending}
          disabled={dirty}
          onClick={() => prune.mutate()}
        >
          <IconTrash aria-hidden="true" />
          {t("admin.settings.audit.pruneNow")}
        </Button>
      )}
    </div>
  );
}
