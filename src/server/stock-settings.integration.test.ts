/**
 * Minimums, targets and locations saved as a table, against a real
 * MySQL/MariaDB. Runs only with TEST_DATABASE_URL (see
 * bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createFixtures,
  openTransaction,
  type ApiCaller,
} from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("stock settings as a table (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "limits");
  let manager: ApiCaller;
  let staff: ApiCaller;
  let warehouseId: number;
  let cable: number;
  let toner: number;

  const stockOf = (articleId: number) =>
    db.stock.findUnique({
      where: { articleId_warehouseId: { articleId, warehouseId } },
      select: {
        quantity: true,
        minQuantity: true,
        targetQuantity: true,
        location: true,
      },
    });
  const row = (articleId: number, data: object = {}) => ({
    articleId,
    minQuantity: 5,
    targetQuantity: 20,
    location: "Shelf 1",
    ...data,
  });

  beforeAll(async () => {
    const boss = await fixtures.user();
    const helper = await fixtures.user();
    manager = fixtures.as(boss);
    staff = fixtures.as(helper);
    warehouseId = await fixtures.warehouse([
      { userId: boss.id, role: "MANAGER" },
      { userId: helper.id, role: "STAFF" },
    ]);
    cable = await fixtures.article();
    toner = await fixtures.article();
    await db.stock.create({
      data: { articleId: cable, warehouseId, quantity: 7, minQuantity: 1 },
    });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("saves several rows, also of articles without stock so far", async () => {
    const saved = await manager.stock.updateManySettings({
      warehouseId,
      rows: [row(cable), row(toner, { targetQuantity: 0, location: " " })],
    });
    expect(saved).toEqual({ updated: 2 });
    expect(await stockOf(cable)).toEqual({
      quantity: 7,
      minQuantity: 5,
      targetQuantity: 20,
      location: "Shelf 1",
    });
    expect(await stockOf(toner)).toEqual({
      quantity: 0,
      minQuantity: 5,
      targetQuantity: 0,
      location: null,
    });
  });

  it("saves all rows or none", async () => {
    const before = await stockOf(cable);
    await expect(
      manager.stock.updateManySettings({
        warehouseId,
        rows: [row(cable, { minQuantity: 9 }), row(2_000_000_000)],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await stockOf(cable)).toEqual(before);
  });

  it("is not disturbed by a booking made while it saves", async () => {
    const before = (await stockOf(toner))!.quantity;
    // the first row is taken, so the saving has begun but cannot go on
    const finish = await openTransaction(db, (tx) =>
      tx.stock.updateMany({
        where: { articleId: cable, warehouseId },
        data: { quantity: { increment: 0 } },
      }),
    );
    const saving = manager.stock.updateManySettings({
      warehouseId,
      rows: [row(cable), row(toner, { minQuantity: 8 })],
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await staff.booking.book({
      type: "RECEIPT",
      articleId: toner,
      warehouseId,
      quantity: 3,
    });
    await finish();
    expect(await saving).toEqual({ updated: 2 });
    expect(await stockOf(toner)).toMatchObject({
      quantity: before + 3,
      minQuantity: 8,
    });
  });

  it("is for managers only", async () => {
    await expect(
      staff.stock.updateManySettings({ warehouseId, rows: [row(cable)] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
