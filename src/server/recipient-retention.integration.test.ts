/**
 * Removing the names of recipients after a while, against a real
 * MySQL/MariaDB. Runs only with TEST_DATABASE_URL (see
 * bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reverse } from "~/server/bookings";
import {
  anonymizeRecipients,
  countExpiredRecipients,
} from "~/server/recipient-retention";
import { createFixtures, openTransaction } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("recipient retention (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "retention");
  // long ago, so that the data of other test files is never old enough
  const NOW = new Date("1995-07-01T12:00:00Z");
  const OLD = new Date("1995-05-01T12:00:00Z");
  const RECENT = new Date("1995-06-20T12:00:00Z");
  const DAYS = 30;
  let user: { id: number; userName: string };
  let articleId: number;
  let warehouseId: number;

  type Recipient = { recipientUserId?: number; recipientName?: string };

  const book = (createdAt: Date, recipient: Recipient) =>
    db.booking.create({
      data: {
        type: "WITHDRAWAL",
        articleId,
        warehouseId,
        quantity: -1,
        stockAfter: 0,
        userId: user.id,
        ticket: "INC-1",
        comment: "for the new office",
        createdAt,
        ...recipient,
      },
    });
  const oldBookings = (count: number) =>
    Array.from({ length: count }, () => ({
      type: "WITHDRAWAL" as const,
      articleId,
      warehouseId,
      quantity: -1,
      stockAfter: 0,
      recipientName: "Erika Muster",
      createdAt: OLD,
    }));
  const reserve = (
    recipient: Recipient,
    data: { status: "OPEN" | "FULFILLED"; closedAt?: Date },
  ) =>
    db.reservation.create({
      data: {
        warehouseId,
        title: "New office",
        createdAt: OLD,
        createdById: user.id,
        ...recipient,
        ...data,
      },
    });
  const bookingOf = (id: number) =>
    db.booking.findUniqueOrThrow({ where: { id } });
  const reservationOf = (id: number) =>
    db.reservation.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    user = await fixtures.user();
    articleId = await fixtures.article();
    warehouseId = await fixtures.warehouse();
  });

  afterAll(() => db.$disconnect());

  it("removes only the names of what is long over", async () => {
    const oldUser = await book(OLD, { recipientUserId: user.id });
    const oldName = await book(OLD, { recipientName: "Erika Muster" });
    const recent = await book(RECENT, { recipientName: "Erika Muster" });
    const closedLongAgo = await reserve(
      { recipientUserId: user.id },
      { status: "FULFILLED", closedAt: OLD },
    );
    const closedRecently = await reserve(
      { recipientName: "Erika Muster" },
      { status: "FULFILLED", closedAt: RECENT },
    );
    const open = await reserve(
      { recipientName: "Erika Muster" },
      { status: "OPEN" },
    );

    const expected = { bookings: 2, reservations: 1 };
    const options = { days: DAYS, now: NOW };
    expect(await countExpiredRecipients(db, options)).toEqual(expected);
    expect(await anonymizeRecipients(db, options)).toEqual(expected);
    expect(await countExpiredRecipients(db, options)).toEqual({
      bookings: 0,
      reservations: 0,
    });

    for (const { id } of [oldUser, oldName]) {
      expect(await bookingOf(id)).toMatchObject({
        recipientUserId: null,
        recipientName: null,
        // what happened stays, only for whom is forgotten
        quantity: -1,
        userId: user.id,
        ticket: "INC-1",
        comment: "for the new office",
      });
    }
    expect(await bookingOf(recent.id)).toEqual(recent);
    expect(await reservationOf(closedLongAgo.id)).toEqual({
      ...closedLongAgo,
      recipientUserId: null,
    });
    expect(await reservationOf(closedRecently.id)).toEqual(closedRecently);
    expect(await reservationOf(open.id)).toEqual(open);
  });

  it("gets through more bookings than fit into one step", async () => {
    await db.booking.createMany({ data: oldBookings(1_203) });
    expect(await anonymizeRecipients(db, { days: DAYS, now: NOW })).toEqual({
      bookings: 1_203,
      reservations: 0,
    });
    expect(
      await db.booking.count({
        where: { articleId, recipientName: { not: null } },
      }),
    ).toBe(1); // the recent one
  });

  it("does not hold up others who are booking", async () => {
    const recent = await db.booking.create({
      data: {
        type: "RECEIPT",
        articleId,
        warehouseId,
        quantity: 1,
        stockAfter: 1,
      },
    });
    await db.booking.createMany({ data: oldBookings(500) });
    // a booking that is not finished yet stops the removal halfway
    const finish = await openTransaction(db, (tx) =>
      tx.booking.create({
        data: {
          type: "RECEIPT",
          articleId,
          warehouseId,
          quantity: 1,
          stockAfter: 2,
        },
      }),
    );
    const removing = anonymizeRecipients(db, { days: DAYS, now: NOW });
    await new Promise((resolve) => setTimeout(resolve, 200));
    // only the old bookings are taken, so another one can be reversed
    await reverse(
      db,
      { id: recent.id, userId: user.id },
      async () => undefined,
    );
    await finish();
    expect(await removing).toEqual({ bookings: 500, reservations: 0 });
  });

  it("records who removed how many names", async () => {
    await book(OLD, { recipientName: "Erika Muster" });
    await anonymizeRecipients(db, {
      days: DAYS,
      now: NOW,
      actor: { id: user.id, name: user.userName },
    });
    const entries = await db.auditLog.findMany({
      where: { actorId: user.id, action: "RECIPIENTS_ANONYMIZED" },
    });
    expect(entries.map((entry) => entry.details)).toEqual([
      { bookings: 1, reservations: 0, retentionDays: DAYS },
    ]);

    // nothing to do, nothing to report
    await anonymizeRecipients(db, {
      days: DAYS,
      now: NOW,
      actor: { id: user.id, name: user.userName },
    });
    expect(
      await db.auditLog.count({
        where: { actorId: user.id, action: "RECIPIENTS_ANONYMIZED" },
      }),
    ).toBe(1);
  });
});
