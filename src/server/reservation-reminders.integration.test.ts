/**
 * Reminders of due reservations against a real MySQL/MariaDB; mails are
 * caught. Runs only with TEST_DATABASE_URL (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as mailModule from "~/server/mail";
import { sendReservationReminders } from "~/server/reservation-reminders";
import { createFixtures, type ApiCaller } from "~/test/database";

const sent = vi.hoisted(() => ({
  mails: [] as mailModule.Mail[],
  /** Addresses the mail server refuses. */
  refused: new Set<string>(),
}));
vi.mock("~/server/mail", async (original) => ({
  ...(await original<typeof mailModule>()),
  sendMail: async (_config: mailModule.SmtpConfig, mail: mailModule.Mail) => {
    if (sent.refused.has(mail.to)) throw new Error("550 no such user");
    sent.mails.push(mail);
  },
}));

const url = process.env.TEST_DATABASE_URL;
const NOW = new Date(2026, 11, 10, 7, 5);
const day = (date: number) => new Date(Date.UTC(2026, 11, date));
const smtp: mailModule.SmtpConfig = {
  enabled: true,
  host: "mail.example.com",
  port: 25,
  security: "NONE",
  user: "",
  password: "",
  from: "stocca@example.com",
};

describe.skipIf(!url)("reservation reminders (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "remind");
  const address = (name: string) => `${name}.${fixtures.suffix}@example.com`;
  let creator: { id: number; userName: string };
  let api: ApiCaller;
  let warehouseId: number;
  let mouse: number;

  const reserve = async (
    title: string,
    dueDate: Date | null,
    data: { createdById?: number | null; warehouseId?: number } = {},
  ) =>
    (
      await db.reservation.create({
        data: {
          warehouseId,
          title,
          dueDate,
          createdById: creator.id,
          items: { create: [{ articleId: mouse, quantity: 3, issued: 1 }] },
          ...data,
        },
      })
    ).id;
  const run = (config: mailModule.SmtpConfig | null = smtp) =>
    sendReservationReminders(db, config, { days: 2, now: NOW });
  /** Mails to the people of this test; other files share the database. */
  const mails = () =>
    sent.mails.filter((mail) => mail.to.includes(fixtures.suffix));
  const remindedAt = async (id: number) =>
    (await db.reservation.findUniqueOrThrow({ where: { id } })).remindedAt;

  beforeAll(async () => {
    creator = await fixtures.user("USER", { email: address("lena") });
    const manager = await fixtures.user("USER", { email: address("max") });
    api = fixtures.as(creator);
    warehouseId = await fixtures.warehouse([
      { userId: creator.id, role: "STAFF" },
      { userId: manager.id, role: "MANAGER" },
    ]);
    mouse = await fixtures.article();
  });

  beforeEach(() => {
    sent.mails = [];
    sent.refused.clear();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    // closed like in the app: deleting them would also lock bookings, which
    // can deadlock with test files that issue reservations at the same time
    await db.reservation.updateMany({
      where: { warehouseId },
      data: { status: "CANCELLED" },
    });
    await db.webhook.deleteMany({ where: { warehouseId } });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("reminds the creator once, with everything in one mail", async () => {
    const soon = await reserve("Rollout Buchhaltung", day(12));
    const overdue = await reserve("Messe", day(8));
    const later = await reserve("Umzug", day(13));
    const open = await reserve("Ohne Termin", null);

    await run();
    expect(mails()).toHaveLength(1);
    const [mail] = mails();
    expect(mail!.to).toBe(address("lena"));
    expect(mail!.text).toContain("Rollout Buchhaltung");
    expect(mail!.text).toContain("Messe");
    expect(mail!.text).not.toContain("Umzug");
    expect(await remindedAt(soon)).not.toBeNull();
    expect(await remindedAt(overdue)).not.toBeNull();
    expect(await remindedAt(later)).toBeNull();
    expect(await remindedAt(open)).toBeNull();

    await run();
    expect(mails()).toHaveLength(1);
  });

  it("asks the managers when the creator cannot be reached", async () => {
    await reserve("Ohne Ersteller", day(11), { createdById: null });
    await run();
    expect(mails().map((mail) => mail.to)).toEqual([address("max")]);
  });

  it("tries again on the next run when the mail was refused", async () => {
    const id = await reserve("Rollout", day(11));
    sent.refused.add(address("lena"));
    await run();
    expect(await remindedAt(id)).toBeNull();

    sent.refused.clear();
    await run();
    expect(mails()).toHaveLength(1);
    expect(await remindedAt(id)).not.toBeNull();
  });

  it("waits while there is no way to tell anybody", async () => {
    const id = await reserve("Rollout", day(11));
    await run(null);
    expect(await remindedAt(id)).toBeNull();
  });

  it("reports due reservations to webhooks, even without mail", async () => {
    const fetch = vi.fn(async (_url: string, _init: { body: string }) => {
      return new Response("ok");
    });
    vi.stubGlobal("fetch", fetch);
    await db.webhook.create({
      data: {
        name: "Teams",
        url: "https://hooks.example.com/x",
        events: ["reservation.due"],
        warehouseId,
      },
    });
    const id = await reserve("Rollout", day(11));
    await run(null);
    const bodies = fetch.mock.calls.map(
      ([, init]) => JSON.parse(init.body) as Record<string, unknown>,
    );
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      event: "reservation.due",
      title: "Reservierung fällig: Rollout",
      data: { reservationId: id, dueDate: "2026-12-11" },
    });
    expect(await remindedAt(id)).not.toBeNull();
  });

  it("does not remind of closed reservations", async () => {
    const id = await reserve("Erledigt", day(10));
    await db.reservation.update({
      where: { id },
      data: { status: "CANCELLED" },
    });
    await run();
    expect(mails()).toEqual([]);
  });

  it("reminds again when the day is moved", async () => {
    const id = await reserve("Rollout", day(11));
    await run();
    const input = { id, title: "Rollout", comment: null };
    // the same day: nothing to repeat
    await api.reservation.update({ ...input, dueDate: "2026-12-11" });
    expect(await remindedAt(id)).not.toBeNull();
    await api.reservation.update({ ...input, dueDate: "2026-12-12" });
    expect(await remindedAt(id)).toBeNull();
  });
});
