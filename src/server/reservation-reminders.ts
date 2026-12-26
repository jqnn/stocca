/**
 * Reminders of due reservations. Once a day, at the time of the low-stock
 * email, whoever created a reservation that is needed within the configured
 * days gets a mail (the warehouse managers if that person cannot be
 * reached), and webhooks get `reservation.due`. A reservation is reported
 * once; moving its day reports it again.
 */
import { createTranslator } from "next-intl";
import { ReservationStatus, WarehouseRole } from "@prisma/client";
import type { db as appDb } from "~/server/db";
import messages from "~/messages/de-DE";
import { isDemoMode } from "~/server/demo/config";
import { localDate } from "~/lib/local-day";
import { isDigestDue, type DigestState } from "~/server/digest";
import {
  escapeHtml,
  getSmtpConfig,
  isMailReady,
  sendMail,
  type SmtpConfig,
} from "~/server/mail";
import { publicOrigin } from "~/server/public-origin";
import { remainingOf } from "~/server/reservations";
import { getSettings, readState, writeState } from "~/server/settings";
import { dispatchEvent } from "~/server/webhooks";

type Db = typeof appDb;

const STATE_KEY = "state.reservationReminders";

type DueReservation = {
  id: number;
  title: string;
  warehouse: string;
  dueDate: Date;
  /** Pieces that are still to be issued. */
  open: number;
};

const mailUserSelect = {
  id: true,
  email: true,
  userName: true,
  displayName: true,
} as const;

const germanDay = new Intl.DateTimeFormat("de-DE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  // date columns are midnight UTC
  timeZone: "UTC",
});

/** The mail to one person; `today` is the local date ("YYYY-MM-DD"). */
export function renderReminder(
  name: string,
  reservations: DueReservation[],
  today: string,
) {
  const t = createTranslator({
    locale: "de-DE",
    messages,
    namespace: "mail.reservation",
  });
  const origin = publicOrigin();
  const rows = reservations.map((reservation) => {
    const overdue = reservation.dueDate.toISOString().slice(0, 10) < today;
    return {
      title: reservation.title,
      details: t("line", {
        warehouse: reservation.warehouse,
        due: t(overdue ? "overdue" : "due", {
          date: germanDay.format(reservation.dueDate),
        }),
        open: reservation.open,
      }),
      url: origin ? `${origin}/dashboard/reservations/${reservation.id}` : null,
    };
  });

  const text = [t("greeting", { name }), "", t("intro"), ""];
  for (const row of rows) {
    text.push(`- ${row.title} ${row.details}`);
    if (row.url) text.push(`  ${row.url}`);
  }
  text.push("", t("footer"));

  const html = [
    `<p>${escapeHtml(t("greeting", { name }))}</p>`,
    `<p>${escapeHtml(t("intro"))}</p>`,
    `<ul>${rows
      .map((row) => {
        const title = escapeHtml(row.title);
        const linked = row.url
          ? `<a href="${escapeHtml(row.url)}">${title}</a>`
          : `<strong>${title}</strong>`;
        return `<li>${linked} ${escapeHtml(row.details)}</li>`;
      })
      .join("")}</ul>`,
    `<p style="color:#666;font-size:12px">${escapeHtml(t("footer"))}</p>`,
  ].join("");

  return {
    subject: t("subject", {
      count: reservations.length,
      title: reservations[0]?.title ?? "",
    }),
    text: text.join("\n"),
    html,
  };
}

/** Open reservations needed within `days` nobody was reminded of yet. */
function loadDue(db: Db, days: number, now: Date) {
  const until = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + days),
  );
  return db.reservation.findMany({
    where: {
      status: ReservationStatus.OPEN,
      remindedAt: null,
      dueDate: { lte: until },
      warehouse: { archived: false },
    },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    select: {
      id: true,
      title: true,
      dueDate: true,
      warehouseId: true,
      items: { select: { quantity: true, issued: true } },
      createdBy: { select: { ...mailUserSelect, active: true } },
      warehouse: {
        select: {
          name: true,
          members: {
            where: {
              role: WarehouseRole.MANAGER,
              user: { active: true, email: { not: null } },
            },
            select: { user: { select: mailUserSelect } },
          },
        },
      },
    },
  });
}

/**
 * Reminds of everything that is due now. Without `config` only webhooks are
 * told. A reservation nobody could be told about is tried again next time.
 */
export async function sendReservationReminders(
  db: Db,
  config: SmtpConfig | null,
  { days, now }: { days: number; now: Date },
) {
  const due = await loadDue(db, days, now);

  const recipients = new Map<
    number,
    { email: string; name: string; reservations: DueReservation[] }
  >();
  for (const reservation of due) {
    const { createdBy, warehouse } = reservation;
    const people =
      createdBy?.active && createdBy.email
        ? [createdBy]
        : warehouse.members.map((member) => member.user);
    for (const person of config ? people : []) {
      const entry = recipients.get(person.id) ?? {
        email: person.email!,
        name: person.displayName ?? person.userName,
        reservations: [],
      };
      entry.reservations.push({
        id: reservation.id,
        title: reservation.title,
        warehouse: warehouse.name,
        dueDate: reservation.dueDate!,
        open: reservation.items.reduce(
          (sum, item) => sum + remainingOf(item),
          0,
        ),
      });
      recipients.set(person.id, entry);
    }
  }

  const told = new Set<number>();
  let sent = 0;
  let failed = 0;
  for (const recipient of recipients.values()) {
    try {
      await sendMail(config!, {
        to: recipient.email,
        ...renderReminder(
          recipient.name,
          recipient.reservations,
          localDate(now),
        ),
      });
      sent++;
      for (const { id } of recipient.reservations) told.add(id);
    } catch (error) {
      failed++;
      console.error(
        `[reminder] Could not send the reservation email: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  for (const reservation of isDemoMode() ? [] : due) {
    const hooks = await dispatchEvent(db, "reservation.due", {
      reservationId: reservation.id,
      warehouseId: reservation.warehouseId,
      title: reservation.title,
    });
    if (hooks > 0) told.add(reservation.id);
  }

  await db.reservation.updateMany({
    where: { id: { in: [...told] } },
    data: { remindedAt: now },
  });
  return { sent, failed };
}

/** Sends the reminders if they are due today. Never throws. */
export async function runReservationReminders(db: Db, now = new Date()) {
  try {
    const [settings, config, last] = await Promise.all([
      getSettings(db),
      getSmtpConfig(db),
      readState<DigestState>(db, STATE_KEY),
    ]);
    const days = settings.reservationReminderDays;
    if (days === 0) return;
    if (!isDigestDue(settings.digestTime, last, now)) return;
    const run = { date: localDate(now), at: now.toISOString() };
    // record the run first, so a slow or failing server is not mailed twice
    await writeState(db, STATE_KEY, { ...run, sent: 0, failed: 0 });
    const result = await sendReservationReminders(
      db,
      isMailReady(config) ? config : null,
      { days, now },
    );
    await writeState(db, STATE_KEY, { ...run, ...result });
  } catch (error) {
    console.error("[reminder] Reservation reminders failed:", error);
  }
}
