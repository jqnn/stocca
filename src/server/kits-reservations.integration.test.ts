/**
 * Kits and reservations against a real MySQL/MariaDB. Runs only with
 * TEST_DATABASE_URL (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { book, reverse } from "~/server/bookings";
import { bookKit, kitCode, kitsAvailable } from "~/server/kits";
import { fulfillReservation, loadReserved } from "~/server/reservations";
import { loadReorderList } from "~/server/stock-queries";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("kits and reservations (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const suffix = `kr${Date.now().toString(36)}`;
  let userId: number;
  let warehouseId: number;
  let mouse: number;
  let cable: number;
  let kitId: number;

  const stockOf = async (articleId: number) =>
    (
      await db.stock.findUnique({
        where: { articleId_warehouseId: { articleId, warehouseId } },
      })
    )?.quantity ?? 0;

  beforeAll(async () => {
    const method =
      (await db.authMethod.findFirst({ where: { type: "LOCAL" } })) ??
      (await db.authMethod.create({
        data: { description: `local-${suffix}` },
      }));
    userId = (
      await db.user.create({
        data: { userName: `int-${suffix}`, authMethodId: method.id },
      })
    ).id;
    warehouseId = (
      await db.warehouse.create({ data: { name: `Kits ${suffix}` } })
    ).id;
    const category = await db.category.create({
      data: { name: `Kits ${suffix}` },
    });
    const create = async (name: string) =>
      (
        await db.article.create({
          data: { code: `${suffix}-${name}`, name, categoryId: category.id },
        })
      ).id;
    mouse = await create("mouse");
    cable = await create("cable");
    await book(db, {
      type: "INITIAL",
      articleId: mouse,
      warehouseId,
      quantity: 10,
      userId,
    });
    await book(db, {
      type: "INITIAL",
      articleId: cable,
      warehouseId,
      quantity: 10,
      userId,
    });
    const kit = await db.kit.create({
      data: {
        code: `${suffix}-kit`,
        name: "Workplace",
        items: {
          create: [
            { articleId: mouse, quantity: 1 },
            { articleId: cable, quantity: 2 },
          ],
        },
      },
    });
    kitId = kit.id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("books every article of a kit, linked to the kit", async () => {
    const results = await bookKit(db, {
      kitId,
      warehouseId,
      type: "WITHDRAWAL",
      quantity: 2,
      userId,
      recipientName: "New colleague",
      ticket: "REQ-7",
    });
    expect(results).toHaveLength(2);
    expect(await stockOf(mouse)).toBe(8);
    expect(await stockOf(cable)).toBe(6);
    const rows = await db.booking.findMany({ where: { kitId } });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.recipientName === "New colleague")).toBe(
      true,
    );
    expect(rows.every((row) => row.ticket === "REQ-7")).toBe(true);
  });

  it("takes a kit back from the person who had it", async () => {
    const results = await bookKit(db, {
      kitId,
      warehouseId,
      type: "RETURN",
      quantity: 1,
      userId,
      recipientName: "New colleague",
    });
    expect(results.map((result) => result.quantity)).toEqual([1, 2]);
    expect(await stockOf(mouse)).toBe(9);
    const row = await db.booking.findUniqueOrThrow({
      where: { id: results[0]!.id },
    });
    expect(row).toMatchObject({
      type: "RETURN",
      recipientName: "New colleague",
    });
    // back to where the following tests expect the stock
    await reverse(db, { id: results[0]!.id, userId }, async () => undefined);
    await reverse(db, { id: results[1]!.id, userId }, async () => undefined);
  });

  it("refuses empty kits", async () => {
    const empty = await db.kit.create({
      data: { code: `${suffix}-empty`, name: "Empty" },
    });
    await expect(
      bookKit(db, {
        kitId: empty.id,
        warehouseId,
        type: "WITHDRAWAL",
        quantity: 1,
        userId,
      }),
    ).rejects.toThrow("KIT_EMPTY");
  });

  it("lowers the available stock and issues the reservation", async () => {
    await db.stock.update({
      where: { articleId_warehouseId: { articleId: mouse, warehouseId } },
      data: { minQuantity: 5, targetQuantity: 12 },
    });
    // 8 on hand: not below the minimum of 5 yet
    expect(
      (await loadReorderList(db, warehouseId)).map((row) => row.article.id),
    ).not.toContain(mouse);

    const reservation = await db.reservation.create({
      data: {
        warehouseId,
        title: "Rollout",
        recipientUserId: userId,
        ticket: "CHG-1",
        items: { create: [{ articleId: mouse, quantity: 4 }] },
      },
    });
    const reserved = await loadReserved(db, { warehouseId });
    expect(reserved.of(mouse, warehouseId)).toBe(4);

    // 8 − 4 reserved = 4 available < 5: reorder up to 12
    const reorder = await loadReorderList(db, warehouseId);
    const row = reorder.find((entry) => entry.article.id === mouse);
    expect(row).toMatchObject({ reserved: 4, suggestion: 8 });

    const { bookings } = await fulfillReservation(db, {
      id: reservation.id,
      comment: null,
      userId,
    });
    expect(bookings).toHaveLength(1);
    expect(await stockOf(mouse)).toBe(4);
    const booked = await db.booking.findUniqueOrThrow({
      where: { id: bookings[0]!.id },
    });
    expect(booked).toMatchObject({
      type: "WITHDRAWAL",
      reservationId: reservation.id,
      recipientUserId: userId,
      ticket: "CHG-1",
      comment: "Rollout",
    });
    expect(
      (await loadReserved(db, { warehouseId })).of(mouse, warehouseId),
    ).toBe(0);
    await expect(
      fulfillReservation(db, { id: reservation.id, comment: null, userId }),
    ).rejects.toThrow("RESERVATION_CLOSED");
  });
});

describe("kit rules", () => {
  it("builds kit barcodes", () => {
    expect(kitCode(7)).toBe("SET-00007");
  });

  it("counts complete kits from the available stock", () => {
    const items = [
      { articleId: 1, quantity: 1 },
      { articleId: 2, quantity: 2 },
    ];
    const stock: Record<number, number> = { 1: 5, 2: 7 };
    expect(kitsAvailable(items, (id) => stock[id] ?? 0)).toBe(3);
    expect(kitsAvailable(items, () => -1)).toBe(0);
    expect(kitsAvailable([], () => 10)).toBe(0);
  });
});
