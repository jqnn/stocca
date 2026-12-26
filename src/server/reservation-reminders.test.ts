import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  renderReminder,
  runReservationReminders,
} from "~/server/reservation-reminders";

const reservation = {
  id: 4,
  title: "Rollout <Buchhaltung>",
  warehouse: "Zentrale",
  dueDate: new Date("2026-12-12T00:00:00Z"),
  open: 7,
};

describe("reservation reminder", () => {
  it("names the reservation, the day and what is still to be issued", () => {
    const mail = renderReminder("Lena", [reservation], "2026-12-10");
    expect(mail.subject).toBe("Reservierung fällig: Rollout <Buchhaltung>");
    expect(mail.text).toContain("Hallo Lena,");
    expect(mail.text).toContain(
      "Rollout <Buchhaltung> (Zentrale): benötigt am 12.12.2026, noch 7 Stück auszugeben",
    );
    expect(mail.html).toContain("Rollout &lt;Buchhaltung&gt;");
    expect(mail.html).not.toContain("<Buchhaltung>");
  });

  it("points out what is overdue", () => {
    const mail = renderReminder(
      "Lena",
      [reservation, { ...reservation, id: 5, title: "Messe" }],
      "2026-12-13",
    );
    expect(mail.subject).toBe("2 Reservierungen fällig");
    expect(mail.text).toContain("Messe (Zentrale): überfällig seit 12.12.2026");
  });
});

describe("daily run", () => {
  const at = (hours: number, day = 10) => new Date(2026, 11, day, hours, 5);
  /** A database whose settings are `values`, remembering the last run. */
  const database = (values: Record<string, unknown> = {}) => {
    let state: { value: unknown } | null = null;
    const findDue = vi.fn().mockResolvedValue([]);
    const db = {
      setting: {
        findMany: () =>
          Promise.resolve(
            Object.entries(values).map(([key, value]) => ({ key, value })),
          ),
        findUnique: ({ where }: { where: { key: string } }) =>
          Promise.resolve(
            where.key === "state.reservationReminders" ? state : null,
          ),
        upsert: ({ update }: { update: { value: unknown } }) => {
          state = update;
          return Promise.resolve(update);
        },
      },
      reservation: { findMany: findDue, updateMany: vi.fn() },
    };
    return { db: db as unknown as PrismaClient, findDue };
  };

  it("looks once a day, from the time of the daily mails on", async () => {
    const { db, findDue } = database({ digestTime: "08:00" });
    await runReservationReminders(db, at(7));
    expect(findDue).not.toHaveBeenCalled();
    await runReservationReminders(db, at(8));
    await runReservationReminders(db, at(9));
    expect(findDue).toHaveBeenCalledTimes(1);
    await runReservationReminders(db, at(8, 11));
    expect(findDue).toHaveBeenCalledTimes(2);
  });

  it("does nothing when the reminder is turned off", async () => {
    const { db, findDue } = database({ reservationReminderDays: 0 });
    await runReservationReminders(db, at(12));
    expect(findDue).not.toHaveBeenCalled();
  });
});
