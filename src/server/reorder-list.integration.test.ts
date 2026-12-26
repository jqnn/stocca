/**
 * The reorder list against a real MySQL/MariaDB: open orders and what other
 * warehouses could give. Runs only with TEST_DATABASE_URL (see
 * bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadReorderList } from "~/server/stock-queries";
import { createFixtures, type ApiCaller } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("reorder list (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "reorder");
  let staff: ApiCaller;
  let reader: ApiCaller;
  let main: number;
  let branch: number;
  let depot: number;
  let archived: number;
  let toner: number;

  const rowOf = async (api: ApiCaller, warehouseId: number) =>
    (await api.stock.reorderList({ warehouseId })).rows.find(
      (row) => row.article.id === toner,
    );
  const setStock = (
    warehouseId: number,
    data: { quantity: number; minQuantity?: number; targetQuantity?: number },
  ) =>
    db.stock.upsert({
      where: { articleId_warehouseId: { articleId: toner, warehouseId } },
      create: { articleId: toner, warehouseId, ...data },
      update: data,
    });

  beforeAll(async () => {
    const worker = await fixtures.user();
    staff = fixtures.as(worker);
    reader = fixtures.as(await fixtures.user());
    const member = { userId: worker.id, role: "STAFF" as const };
    main = await fixtures.warehouse([member]);
    branch = await fixtures.warehouse([member]);
    depot = await fixtures.warehouse();
    archived = await fixtures.warehouse([member]);
    await db.warehouse.update({
      where: { id: archived },
      data: { archived: true },
    });
    toner = await fixtures.article();
    await setStock(main, { quantity: 1, minQuantity: 5, targetQuantity: 10 });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("keeps an order on the list until everything has arrived", async () => {
    await staff.stock.markOrdered({
      articleId: toner,
      warehouseId: main,
      quantity: 9,
    });
    const receive = (quantity: number) =>
      staff.booking.book({
        type: "RECEIPT",
        articleId: toner,
        warehouseId: main,
        quantity,
      });

    // 1 + 6 = 7 on hand: enough again, but 3 are still to come
    await receive(6);
    expect(await rowOf(staff, main)).toMatchObject({
      quantity: 7,
      orderedQuantity: 3,
      needed: false,
      missing: 0,
      suggestion: 0,
    });
    expect((await staff.booking.summary({ warehouseId: main })).ordered).toBe(
      1,
    );
    // the daily email only lists what somebody has to order
    expect(await loadReorderList(db, main, { onlyOpen: true })).toEqual([]);

    await receive(3);
    expect(await rowOf(staff, main)).toBeUndefined();
  });

  it("offers what other warehouses can spare", async () => {
    await setStock(main, { quantity: 1 });
    await setStock(branch, { quantity: 9, minQuantity: 5 });
    await setStock(depot, { quantity: 30 });
    await setStock(archived, { quantity: 50 });

    // the largest surplus first; staff may only move stock they can book
    expect(await rowOf(staff, main)).toMatchObject({
      needed: true,
      suggestion: 9,
      transfers: [
        { warehouse: { id: depot }, surplus: 30, canTransfer: false },
        { warehouse: { id: branch }, surplus: 4, canTransfer: true },
      ],
    });
    expect(
      (await rowOf(reader, main))?.transfers.map((entry) => entry.canTransfer),
    ).toEqual([false, false]);
  });

  it("does not offer reserved stock", async () => {
    await db.reservation.create({
      data: {
        warehouseId: branch,
        title: "Rollout",
        items: { create: [{ articleId: toner, quantity: 4 }] },
      },
    });
    const row = await rowOf(staff, main);
    expect(row?.transfers.map((entry) => entry.warehouse.id)).toEqual([depot]);
  });
});
