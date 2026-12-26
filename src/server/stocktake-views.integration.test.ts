/**
 * What a stocktake shows to whom, against a real MySQL/MariaDB. Runs only
 * with TEST_DATABASE_URL (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFixtures, type ApiCaller } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("stocktake views (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "count");
  let manager: ApiCaller;
  let staff: ApiCaller;
  let warehouseId: number;
  let cable: number;

  beforeAll(async () => {
    const boss = await fixtures.user();
    const helper = await fixtures.user();
    manager = fixtures.as(boss);
    staff = fixtures.as(helper);
    warehouseId = await fixtures.warehouse([
      { userId: boss.id, role: "MANAGER" },
      { userId: helper.id, role: "STAFF" },
    ]);
    const add = async (name: string, location: string | null) => {
      const articleId = await fixtures.article({ name });
      await db.stock.create({
        data: { articleId, warehouseId, quantity: 4, location },
      });
      return articleId;
    };
    await add("Mouse", "Shelf 10");
    await add("Adapter", null);
    await add("Toner", "Shelf 2");
    cable = await add("Cable", "Shelf 2");
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("lists what is still to be counted along the shelves", async () => {
    const { id } = await manager.stocktake.start({ warehouseId });
    const { uncounted } = await staff.stocktake.get({ id });
    expect(
      uncounted.map((row) => [row.location, row.article.name, row.quantity]),
    ).toEqual([
      ["Shelf 2", "Cable", 4],
      ["Shelf 2", "Toner", 4],
      ["Shelf 10", "Mouse", 4],
      [null, "Adapter", 4],
    ]);
    await manager.stocktake.cancel({ id });
  });

  it("keeps the system stock from staff while they count blind", async () => {
    const { id } = await manager.stocktake.start({ warehouseId, blind: true });
    const saved = await staff.stocktake.count({
      stocktakeId: id,
      articleId: cable,
      quantity: 3,
      mode: "set",
    });
    expect(saved).toMatchObject({ counted: 3, stockAtCount: null });

    const forStaff = await staff.stocktake.get({ id });
    expect(forStaff.blind).toBe(true);
    expect(forStaff.items).toMatchObject([
      { counted: 3, stockAtCount: null, currentStock: null, difference: null },
    ]);
    expect(forStaff.uncounted.map((row) => row.quantity)).toEqual([
      null,
      null,
      null,
    ]);

    // managers decide about the differences
    const forManager = await manager.stocktake.get({ id });
    expect(forManager.items).toMatchObject([
      { counted: 3, stockAtCount: 4, currentStock: 4, difference: -1 },
    ]);
    expect(forManager.uncounted.map((row) => row.quantity)).toEqual([4, 4, 4]);

    // nothing to hide once it is over
    await manager.stocktake.complete({ id, comment: "x" });
    const closed = await staff.stocktake.get({ id });
    expect(closed.items).toMatchObject([
      { counted: 3, stockAtCount: 4, difference: -1 },
    ]);
  });
});
