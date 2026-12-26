import "server-only";

import type { db as appDb } from "~/server/db";
import { audit } from "~/server/audit";
import {
  getLastAuditPrune,
  getLastDirectorySync,
  getSettings,
  setLastAuditPrune,
} from "~/server/settings";
import { runDirectorySync } from "~/server/directory-sync";
import { runLowStockDigest } from "~/server/digest";
import { runReservationReminders } from "~/server/reservation-reminders";
import { runRecipientRetention } from "~/server/recipient-retention";
import { runWebhookDigest } from "~/server/webhooks";
import { isSetupComplete } from "~/server/setup";

type Db = typeof appDb;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** How often the scheduler checks whether a job is due. */
const TICK_MS = 5 * 60 * 1000;
/** Delay of the first check after start, so start-up stays quick. */
const FIRST_TICK_MS = 60 * 1000;
/** Audit log retention is applied at most this often. */
const AUDIT_PRUNE_EVERY_MS = 6 * HOUR_MS;

const globalForMaintenance = globalThis as unknown as {
  stoccaMaintenanceTimer: ReturnType<typeof setTimeout> | undefined;
};

/** Deletes audit log entries older than the configured retention. */
export async function pruneAuditLog(db: Db, retentionDays: number) {
  if (retentionDays <= 0) return 0;
  const before = new Date(Date.now() - retentionDays * DAY_MS);
  const { count } = await db.auditLog.deleteMany({
    where: { createdAt: { lt: before } },
  });
  await setLastAuditPrune(db, { at: new Date().toISOString(), deleted: count });
  if (count > 0) {
    await audit(db, {
      action: "AUDIT_LOG_PRUNED",
      details: { deleted: count, retentionDays },
    });
  }
  return count;
}

/** Deletes sessions that have expired; Better Auth only drops them when used. */
export async function pruneExpiredSessions(db: Db, now = Date.now()) {
  const { count } = await db.session.deleteMany({
    where: { expiresAt: { lt: new Date(now) } },
  });
  return count;
}

function isDue(last: string | null | undefined, everyMs: number, now: number) {
  if (!last) return true;
  const at = Date.parse(last);
  return Number.isNaN(at) || now - at >= everyMs;
}

/** Runs every job whose interval has passed. Never throws. */
export async function runMaintenance(db: Db, now = Date.now()) {
  try {
    const settings = await getSettings(db);

    if (settings.directorySyncEnabled) {
      const last = await getLastDirectorySync(db);
      if (
        isDue(
          last?.finishedAt,
          settings.directorySyncIntervalHours * HOUR_MS,
          now,
        )
      ) {
        await runDirectorySync(db, { trigger: "schedule" });
      }
    }

    if (settings.auditRetentionDays > 0) {
      const last = await getLastAuditPrune(db);
      if (isDue(last?.at, AUDIT_PRUNE_EVERY_MS, now)) {
        await pruneAuditLog(db, settings.auditRetentionDays);
      }
    }

    await pruneExpiredSessions(db, now);
    await runRecipientRetention(db, new Date(now));
    await runLowStockDigest(db, new Date(now));
    await runWebhookDigest(db, new Date(now));
    await runReservationReminders(db, new Date(now));
  } catch (error) {
    console.error("[maintenance] Scheduled maintenance failed:", error);
  }
}

/** Skips the jobs until the setup page has created the schema and a user. */
async function runWhenSetUp(db: Db) {
  if (await isSetupComplete()) await runMaintenance(db);
}

/**
 * Checks periodically whether the directory sync, the cleanup of the audit
 * log and of old recipients or the daily messages are due (see the admin
 * settings), and removes expired sessions. The "last run" timestamps live in
 * the database, so a restart does not reset the intervals.
 */
export function startMaintenanceScheduler(db: Db) {
  // `next dev` may evaluate instrumentation more than once
  if (globalForMaintenance.stoccaMaintenanceTimer) return;

  const schedule = (delay: number) => {
    globalForMaintenance.stoccaMaintenanceTimer = setTimeout(() => {
      void runWhenSetUp(db).finally(() => schedule(TICK_MS));
    }, delay);
    // never keep the process alive just for maintenance
    globalForMaintenance.stoccaMaintenanceTimer.unref?.();
  };
  schedule(FIRST_TICK_MS);
}
