/**
 * The stock of a past day, worked out from the bookings, against a real
 * MySQL/MariaDB. Runs only with TEST_DATABASE_URL (see
 * bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { book, transfer } from "~/server/bookings";
import { createFixtures, type ApiCaller } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("stock of a past day (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "past");
  let api: ApiCaller;
  let userId: number;
  let main: number;
  let branch: number;
  let closed: number;
  let cable: number;
  let old: number;
  let search: string;

  const long = new Date(2025, 0, 1);
  /** Books and moves the booking to `at`. */
  const bookAt = async (
    at: Date,
    type: "INITIAL" | "RECEIPT" | "WITHDRAWAL",
    articleId: number,
    warehouseId: number,
    quantity: number,
  ) => {
    const { id } = await book(db, {
      type,
      articleId,
      warehouseId,
      quantity,
      userId,
    });
    await db.booking.update({ where: { id }, data: { createdAt: at } });
  };
  const stockAt = (date: string, input: object = {}) =>
    api.stock.at({ date, search, ...input });
  /** The quantities per article and warehouse of this test. */
  const quantities = async (date: string) => {
    const { rows } = await stockAt(date);
    return Object.fromEntries(
      rows.map((row) => [
        row.id,
        [main, branch, closed].map((id) => row.stock[id]?.quantity ?? 0),
      ]),
    );
  };

  beforeAll(async () => {
    const user = await fixtures.user("ADMINISTRATOR");
    userId = user.id;
    api = fixtures.as(user);
    [main, branch, closed] = [
      await fixtures.warehouse(),
      await fixtures.warehouse(),
      await fixtures.warehouse(),
    ];
    await db.warehouse.updateMany({
      where: { id: { in: [main, branch, closed] } },
      data: { createdAt: long },
    });
    // every article of this test carries the suffix in its name
    search = fixtures.suffix;
    cable = await fixtures.article();
    old = await fixtures.article();
    await db.article.updateMany({
      where: { id: { in: [cable, old] } },
      data: { createdAt: long },
    });

    await bookAt(new Date(2025, 11, 30, 9), "INITIAL", cable, main, 10);
    await bookAt(new Date(2025, 11, 31, 23, 59), "WITHDRAWAL", cable, main, 3);
    await bookAt(new Date(2026, 0, 1, 0, 0), "RECEIPT", cable, main, 5);
    const { out, in: into } = await transfer(db, {
      articleId: cable,
      fromWarehouseId: main,
      toWarehouseId: branch,
      quantity: 4,
      comment: null,
      userId,
    });
    await db.booking.updateMany({
      where: { id: { in: [out.id, into.id] } },
      data: { createdAt: new Date(2026, 0, 2, 12) },
    });

    // gone since: the article is deactivated, the warehouse archived
    await bookAt(new Date(2025, 11, 30, 9), "INITIAL", old, closed, 2);
    await bookAt(new Date(2026, 0, 3, 9), "WITHDRAWAL", old, closed, 2);
    await db.article.update({ where: { id: old }, data: { active: false } });
    await db.warehouse.update({
      where: { id: closed },
      data: { archived: true },
    });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("adds up the bookings until the end of the day", async () => {
    expect((await quantities("2025-12-30"))[cable]).toEqual([10, 0, 0]);
    expect((await quantities("2025-12-31"))[cable]).toEqual([7, 0, 0]);
    expect((await quantities("2026-01-01"))[cable]).toEqual([12, 0, 0]);
    expect((await quantities("2026-01-02"))[cable]).toEqual([8, 4, 0]);
  });

  it("agrees with the current stock today", async () => {
    const today = await quantities(new Date().toISOString().slice(0, 10));
    const { rows } = await api.stock.list({ search });
    for (const row of rows) {
      expect(today[row.id]).toEqual(
        [main, branch, closed].map((id) => row.stock[id]?.quantity ?? 0),
      );
    }
  });

  it("shows what was there then, even if it is gone by now", async () => {
    const then = await stockAt("2025-12-31");
    expect(then.warehouses.map((warehouse) => warehouse.id)).toContain(closed);
    expect(then.rows.find((row) => row.id === old)).toMatchObject({
      active: false,
      total: 2,
    });
    const later = await stockAt("2026-01-03");
    expect(later.warehouses.map((warehouse) => warehouse.id)).not.toContain(
      closed,
    );
    expect(later.rows.map((row) => row.id)).not.toContain(old);
  });

  it("leaves out what did not exist yet", async () => {
    const { warehouses, rows } = await stockAt("2024-12-31");
    const ids = warehouses.map((warehouse) => warehouse.id);
    expect(ids).not.toContain(main);
    expect(rows).toEqual([]);
  });

  it("can be limited to one warehouse", async () => {
    const { warehouses, rows } = await stockAt("2026-01-02", {
      warehouseId: branch,
    });
    expect(warehouses.map((warehouse) => warehouse.id)).toEqual([branch]);
    expect(rows).toMatchObject([{ id: cable, total: 4 }]);
  });

  it("knows no days to come", async () => {
    const later = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await expect(
      stockAt(later.toISOString().slice(0, 10)),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(stockAt("2026-02-30")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});
