"use client";

import * as React from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { IconUserOff } from "@tabler/icons-react";
import { api } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { ErrorState } from "~/components/states/error-state";
import { TextSkeleton } from "~/components/states/skeletons";
import { useDebounced } from "~/hooks/use-debounced";
import {
  RECIPIENT_RETENTION_MAX_DAYS,
  RECIPIENT_RETENTION_MIN_DAYS,
} from "~/lib/settings";
import { showToast } from "~/lib/utils";
import { pastOrNow } from "~/app/dashboard/(admin)/settings/directory-sync-status";

/**
 * Shows what the entered retention would remove, even before it is saved:
 * the names cannot be brought back. Plus the last run and "remove now".
 */
export function RecipientRetentionStatus({
  days: entered,
  savedDays,
  dirty,
}: {
  /** The value in the form; undefined while the field is empty. */
  days: number | undefined;
  /** The saved value; the button applies it, not unsaved input. */
  savedDays: number;
  dirty: boolean;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const utils = api.useUtils();
  const [confirming, setConfirming] = React.useState(false);
  const { data: status } = api.settings.status.useQuery();
  const lastRun = status?.lastRecipientCleanup;

  const days = useDebounced(entered) ?? 0;
  const counted =
    Number.isInteger(days) &&
    days >= RECIPIENT_RETENTION_MIN_DAYS &&
    days <= RECIPIENT_RETENTION_MAX_DAYS;
  const expired = api.settings.expiredRecipients.useQuery(
    { days },
    { enabled: counted },
  );
  const anonymize = api.settings.anonymizeRecipients.useMutation();

  if (counted && expired.error && !expired.data) {
    return (
      <ErrorState
        title={t("errors.load.expiredRecipients")}
        error={expired.error}
        onRetry={() => void expired.refetch()}
        className="py-6"
      />
    );
  }
  const found = expired.data;
  const nothing = found?.bookings === 0 && found.reservations === 0;
  const amount =
    found &&
    t("admin.settings.privacy.amount", {
      bookings: found.bookings,
      reservations: found.reservations,
    });

  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 px-1">
      <div className="text-muted-foreground flex flex-col gap-0.5 text-sm">
        <span role="status">
          {!counted ? (
            t("admin.settings.privacy.off")
          ) : !found ? (
            <TextSkeleton className="w-56" />
          ) : nothing ? (
            t("admin.settings.privacy.nothing", { days })
          ) : (
            t("admin.settings.privacy.expired", { days, amount: amount! })
          )}
        </span>
        {lastRun && (
          <span
            className="text-xs"
            // the server's "seconds ago" is a moment older than the browser's
            suppressHydrationWarning
          >
            {t("admin.settings.privacy.lastRun", {
              time: format.relativeTime(pastOrNow(lastRun.at, now), now),
              count: lastRun.bookings + lastRun.reservations,
            })}
          </span>
        )}
      </div>
      {savedDays > 0 && (
        <Button
          type="button"
          variant="outline"
          disabled={dirty || !found || nothing}
          onClick={() => setConfirming(true)}
        >
          <IconUserOff aria-hidden="true" />
          {t("admin.settings.privacy.runNow")}
        </Button>
      )}
      {confirming && (
        <ConfirmDialog
          open
          setOpen={setConfirming}
          destructive
          title={t("admin.settings.privacy.confirmTitle")}
          description={t("admin.settings.privacy.confirmDescription", {
            amount: amount ?? "",
          })}
          confirmLabel={t("admin.settings.privacy.runNow")}
          onConfirm={async () => {
            const removed = await anonymize.mutateAsync();
            showToast(
              t("admin.settings.privacy.done", {
                count: removed.bookings + removed.reservations,
              }),
            );
            void utils.settings.expiredRecipients.invalidate();
            void utils.settings.status.invalidate();
            void utils.admin.auditLog.invalidate();
            void utils.booking.invalidate();
            void utils.reservation.invalidate();
          }}
        />
      )}
    </div>
  );
}
