/**
 * Issuing reservations in parts against a real MySQL/MariaDB. Runs only with
 * TEST_DATABASE_URL (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadReserved } from "~/server/reservations";
import { createFixtures, type ApiCaller } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("issuing reservations in parts (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "partial");
  let api: ApiCaller;
  let warehouseId: number;
  let mouse: number;
  let cable: number;
  let id: number;

  const get = () => api.reservation.get({ id });
  const issuedOf = async () =>
    Object.fromEntries(
      (await get()).items.map((item) => [item.article.id, item.issued]),
    );
  const reservedOf = async (articleId: number) =>
    (await loadReserved(db, { warehouseId })).of(articleId, warehouseId);
  const stockOf = async (articleId: number) =>
    (
      await db.stock.findUniqueOrThrow({
        where: { articleId_warehouseId: { articleId, warehouseId } },
      })
    ).quantity;

  beforeAll(async () => {
    const user = await fixtures.user();
    api = fixtures.as(user);
    warehouseId = await fixtures.warehouse([
      { userId: user.id, role: "MANAGER" },
    ]);
  });

  beforeEach(async () => {
    mouse = await fixtures.article();
    cable = await fixtures.article();
    await db.stock.createMany({
      data: [
        { articleId: mouse, warehouseId, quantity: 20 },
        { articleId: cable, warehouseId, quantity: 20 },
      ],
    });
    const reservation = await api.reservation.create({
      warehouseId,
      title: "Rollout",
      items: [
        { articleId: mouse, quantity: 5 },
        { articleId: cable, quantity: 10 },
      ],
    });
    id = reservation.id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("keeps the rest reserved until everything is issued", async () => {
    const first = await api.reservation.fulfill({
      id,
      items: [
        { articleId: mouse, quantity: 2 },
        // nothing of this one yet
        { articleId: cable, quantity: 0 },
      ],
    });
    expect(first).toEqual({ bookings: 1, closed: false });
    expect(await get()).toMatchObject({ status: "OPEN", closedAt: null });
    expect(await issuedOf()).toEqual({ [mouse]: 2, [cable]: 0 });
    expect(await stockOf(mouse)).toBe(18);
    expect(await reservedOf(mouse)).toBe(3);
    expect(await reservedOf(cable)).toBe(10);

    // without a list: everything that is left
    const rest = await api.reservation.fulfill({ id });
    expect(rest).toEqual({ bookings: 2, closed: true });
    expect((await get()).status).toBe("FULFILLED");
    expect(await issuedOf()).toEqual({ [mouse]: 5, [cable]: 10 });
    expect(await stockOf(mouse)).toBe(15);
    expect(await stockOf(cable)).toBe(10);
  });

  it("does not book fully issued articles again", async () => {
    await api.reservation.fulfill({
      id,
      items: [{ articleId: mouse, quantity: 5 }],
    });
    const rest = await api.reservation.fulfill({ id });
    expect(rest).toEqual({ bookings: 1, closed: true });
    expect(await stockOf(mouse)).toBe(15);
  });

  it("refuses more than is still reserved", async () => {
    await api.reservation.fulfill({
      id,
      items: [{ articleId: mouse, quantity: 4 }],
    });
    for (const items of [
      [{ articleId: mouse, quantity: 2 }],
      // the same article twice counts together
      [
        { articleId: cable, quantity: 6 },
        { articleId: cable, quantity: 5 },
      ],
      [{ articleId: await fixtures.article(), quantity: 1 }],
    ]) {
      await expect(api.reservation.fulfill({ id, items })).rejects.toThrow(
        "RESERVATION_EXCEEDED",
      );
    }
    await expect(
      api.reservation.fulfill({
        id,
        items: [{ articleId: mouse, quantity: 0 }],
      }),
    ).rejects.toThrow("RESERVATION_EMPTY");
    // nothing of the refused ones was booked
    expect(await stockOf(mouse)).toBe(16);
    expect(await stockOf(cable)).toBe(20);
  });

  it("never issues more than reserved when two people issue at once", async () => {
    const settled = await Promise.allSettled(
      [1, 2, 3].map(() =>
        api.reservation.fulfill({
          id,
          items: [{ articleId: mouse, quantity: 3 }],
        }),
      ),
    );
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stockOf(mouse)).toBe(17);
  });

  it("does not count issued pieces against the stock twice", async () => {
    await api.reservation.fulfill({
      id,
      items: [{ articleId: mouse, quantity: 2 }],
    });
    const item = (await get()).items.find((row) => row.article.id === mouse);
    // 18 on hand, 3 of them held by this reservation itself
    expect(item).toMatchObject({ stock: 18, available: 18 });
    const { rows } = await api.reservation.list({ warehouseId });
    expect(rows.find((row) => row.id === id)).toMatchObject({
      pieces: 15,
      issued: 2,
    });
  });

  it("does not let the reserved quantity drop below what was issued", async () => {
    await api.reservation.fulfill({
      id,
      items: [{ articleId: mouse, quantity: 2 }],
    });
    for (const quantity of [0, 1]) {
      await expect(
        api.reservation.setItem({
          reservationId: id,
          articleId: mouse,
          quantity,
        }),
      ).rejects.toThrow("RESERVATION_ISSUED");
    }
    await api.reservation.setItem({
      reservationId: id,
      articleId: mouse,
      quantity: 2,
    });
    expect(await reservedOf(mouse)).toBe(0);
  });

  it("reserves the pieces again when an issue is reversed", async () => {
    await api.reservation.fulfill({
      id,
      items: [{ articleId: mouse, quantity: 2 }],
    });
    const booking = await db.booking.findFirstOrThrow({
      where: { reservationId: id },
    });
    await api.booking.reverse({ id: booking.id });
    expect(await issuedOf()).toEqual({ [mouse]: 0, [cable]: 0 });
    expect(await reservedOf(mouse)).toBe(5);
  });

  it("leaves a closed reservation alone when an issue is reversed", async () => {
    await api.reservation.fulfill({ id });
    const booking = await db.booking.findFirstOrThrow({
      where: { reservationId: id, articleId: mouse },
    });
    await api.booking.reverse({ id: booking.id });
    expect(await get()).toMatchObject({ status: "FULFILLED" });
    expect(await reservedOf(mouse)).toBe(0);
  });

  it("frees the rest when a partly issued reservation is ended", async () => {
    await api.reservation.fulfill({
      id,
      items: [{ articleId: mouse, quantity: 2 }],
    });
    await api.reservation.cancel({ id });
    // something was handed out, so it was not cancelled
    expect(await get()).toMatchObject({ status: "FULFILLED" });
    expect(await reservedOf(mouse)).toBe(0);
    expect(await reservedOf(cable)).toBe(0);
  });

  it("adds up what is reserved while other reservations disappear", async () => {
    // deleting a warehouse takes its reservations along at any moment
    let running = true;
    const churn = async () => {
      while (running) {
        const other = await db.reservation.create({
          data: {
            warehouseId,
            title: "Gone in a moment",
            items: { create: [{ articleId: mouse, quantity: 1 }] },
          },
        });
        await db.reservation.delete({ where: { id: other.id } });
      }
    };
    const others = Promise.all([churn(), churn(), churn()]);
    try {
      for (let i = 0; i < 100; i++) {
        const reserved = await loadReserved(db);
        expect(reserved.of(cable, warehouseId)).toBe(10);
      }
    } finally {
      running = false;
      await others;
    }
  });

  it("cancels a reservation nothing was issued of", async () => {
    await api.reservation.cancel({ id });
    expect(await get()).toMatchObject({ status: "CANCELLED" });
    await expect(api.reservation.cancel({ id })).rejects.toThrow(
      "RESERVATION_CLOSED",
    );
  });
});
