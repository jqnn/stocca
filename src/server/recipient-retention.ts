/**
 * Data protection: some time after a booking or a reservation is over,
 * stocca forgets who received the articles. What was booked, by whom, and
 * the ticket and the comment stay.
 */
import "server-only";

import type { db as appDb } from "~/server/db";
import { audit, type AuditEntry } from "~/server/audit";
import { inTransaction, type Tx } from "~/server/bookings";
import {
  getLastRecipientCleanup,
  getSettings,
  setLastRecipientCleanup,
} from "~/server/settings";

type Db = typeof appDb;
type Period = { days: number; now?: Date };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The scheduled job runs at most this often. */
const RUN_EVERY_MS = DAY_MS;
/** Rows changed at a time, so that nobody has to wait to book. */
const BATCH_SIZE = 500;

const NOBODY = { recipientUserId: null, recipientName: null };
/** Never both at once, and each has an index of its own. */
const RECIPIENTS = [
  { recipientUserId: { not: null } },
  { recipientName: { not: null } },
];

/** What to look for: names in old bookings and long closed reservations. */
function expired({ days, now = new Date() }: Period) {
  const before = { lt: new Date(now.getTime() - days * DAY_MS) };
  return {
    bookings: RECIPIENTS.map((named) => ({ ...named, createdAt: before })),
    // null while the reservation is open
    reservations: RECIPIENTS.map((named) => ({ ...named, closedAt: before })),
  };
}

const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);

/** How many bookings and reservations would lose their recipient. */
export async function countExpiredRecipients(
  db: Pick<Db, "booking" | "reservation">,
  period: Period,
) {
  const { bookings, reservations } = expired(period);
  const [bookingCounts, reservationCounts] = await Promise.all([
    Promise.all(bookings.map((where) => db.booking.count({ where }))),
    Promise.all(reservations.map((where) => db.reservation.count({ where }))),
  ]);
  return {
    bookings: sum(bookingCounts),
    reservations: sum(reservationCounts),
  };
}

/**
 * Changes the rows `find` returns until there are none left. `change` runs
 * like a booking: it locks only its rows and is repeated after a deadlock.
 */
async function inBatches(
  db: Db,
  find: () => Promise<{ id: number }[]>,
  change: (tx: Tx, ids: number[]) => Promise<unknown>,
) {
  let total = 0;
  for (;;) {
    const ids = (await find()).map((row) => row.id);
    if (ids.length > 0) await inTransaction(db, (tx) => change(tx, ids));
    total += ids.length;
    if (ids.length < BATCH_SIZE) return total;
  }
}

/** Removes the recipients from everything older than `days`; 0 keeps all. */
export async function anonymizeRecipients(
  db: Db,
  {
    actor,
    ...period
  }: Period & {
    /** Who started it by hand. */
    actor?: AuditEntry["actor"];
  },
) {
  const removed = { bookings: 0, reservations: 0 };
  if (period.days <= 0) return removed;

  const { bookings, reservations } = expired(period);
  const page = { select: { id: true }, take: BATCH_SIZE } as const;
  for (const where of bookings) {
    removed.bookings += await inBatches(
      db,
      () => db.booking.findMany({ where, ...page }),
      (tx, ids) =>
        tx.booking.updateMany({ where: { id: { in: ids } }, data: NOBODY }),
    );
  }
  for (const where of reservations) {
    removed.reservations += await inBatches(
      db,
      () => db.reservation.findMany({ where, ...page }),
      (tx, ids) =>
        tx.reservation.updateMany({ where: { id: { in: ids } }, data: NOBODY }),
    );
  }

  await setLastRecipientCleanup(db, {
    at: (period.now ?? new Date()).toISOString(),
    ...removed,
  });
  if (removed.bookings + removed.reservations > 0) {
    await audit(db, {
      action: "RECIPIENTS_ANONYMIZED",
      actor,
      details: { ...removed, retentionDays: period.days },
    });
  }
  return removed;
}

/** Removes old recipients if it is time to look for them. Never throws. */
export async function runRecipientRetention(db: Db, now = new Date()) {
  try {
    const { recipientRetentionDays: days } = await getSettings(db);
    if (days === 0) return;
    const last = await getLastRecipientCleanup(db);
    if (last && now.getTime() - Date.parse(last.at) < RUN_EVERY_MS) return;
    await anonymizeRecipients(db, { days, now });
  } catch (error) {
    console.error("[retention] Removing old recipients failed:", error);
  }
}
