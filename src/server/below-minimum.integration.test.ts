/**
 * Every view must agree on what is below its minimum: the stock on hand minus
 * what open reservations hold. Runs only with TEST_DATABASE_URL (see
 * bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFixtures, type ApiCaller } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("below the minimum (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "below");
  let api: ApiCaller;
  let warehouseId: number;
  let mouse: number;
  let cable: number;
  let reservationId: number;

  /** Which articles each view reports as below their minimum. */
  async function views() {
    const [warehouses, list, summary, reorder] = await Promise.all([
      api.warehouse.list(),
      api.stock.list({ warehouseId, filter: "belowMinimum" }),
      api.booking.summary({ warehouseId }),
      api.stock.reorderList({ warehouseId }),
    ]);
    return {
      overview: warehouses.find((row) => row.id === warehouseId)?.belowMinimum,
      stockList: list.rows.map((row) => row.id),
      dashboard: summary.belowMinimum,
      reorder: reorder.rows.map((row) => row.article.id),
    };
  }

  beforeAll(async () => {
    const user = await fixtures.user("ADMINISTRATOR");
    api = fixtures.as(user);
    warehouseId = await fixtures.warehouse();
    mouse = await fixtures.article();
    cable = await fixtures.article();
    await db.stock.createMany({
      data: [
        { articleId: mouse, warehouseId, quantity: 8, minQuantity: 5 },
        { articleId: cable, warehouseId, quantity: 8, minQuantity: 5 },
      ],
    });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("reports nothing while the stock covers the minimum", async () => {
    expect(await views()).toEqual({
      overview: 0,
      stockList: [],
      dashboard: 0,
      reorder: [],
    });
  });

  it("counts open reservations in every view", async () => {
    const reservation = await db.reservation.create({
      data: {
        warehouseId,
        title: "Rollout",
        items: {
          create: [
            { articleId: mouse, quantity: 4 },
            { articleId: cable, quantity: 3 },
          ],
        },
      },
    });
    reservationId = reservation.id;
    expect(await views()).toEqual({
      overview: 1,
      stockList: [mouse],
      dashboard: 1,
      reorder: [mouse],
    });

    const { rows } = await api.stock.list({ warehouseId });
    const row = (id: number) => rows.find((entry) => entry.id === id);
    expect(row(mouse)).toMatchObject({
      belowMinimum: true,
      stock: { [warehouseId]: { quantity: 8, reserved: 4 } },
    });
    expect(row(cable)).toMatchObject({
      belowMinimum: false,
      stock: { [warehouseId]: { quantity: 8, reserved: 3 } },
    });
  });

  it("warns after a booking when only the free stock is short", async () => {
    // 8 → 7 on hand, 3 reserved: 4 free, minimum 5
    const booking = await api.booking.book({
      type: "WITHDRAWAL",
      articleId: cable,
      warehouseId,
      quantity: 1,
    });
    expect(booking).toMatchObject({
      stockAfter: 7,
      reserved: 3,
      belowMinimum: true,
      belowReserved: false,
    });
    await api.booking.reverse({ id: booking.id });
  });

  it("warns for the articles of a kit in the same way", async () => {
    const kit = await db.kit.create({
      data: {
        code: `KIT-${fixtures.suffix}`,
        name: "Kit",
        items: { create: [{ articleId: cable, quantity: 1 }] },
      },
    });
    const { bookings } = await api.kit.book({
      kitId: kit.id,
      warehouseId,
      type: "WITHDRAWAL",
      quantity: 1,
    });
    expect(bookings[0]).toMatchObject({ stockAfter: 7, belowMinimum: true });
    await api.booking.reverse({ id: bookings[0]!.id });
  });

  it("frees the stock once the reservation is closed", async () => {
    await api.reservation.cancel({ id: reservationId });
    expect(await views()).toMatchObject({ overview: 0, stockList: [] });
  });
});
