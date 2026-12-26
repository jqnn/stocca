/**
 * Booking logic against a real MySQL/MariaDB (row locks, unique constraints,
 * transactions). Runs only with TEST_DATABASE_URL pointing at a disposable
 * database with the migrations applied, e.g.
 *
 *   TEST_DATABASE_URL=mysql://root:root@localhost:33079/stocca bunx vitest run bookings.integration
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adjust, book, reverse, transfer } from "~/server/bookings";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("bookings (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  let userId: number;
  let main: number;
  let branch: number;
  let articleId: number;
  const suffix = Date.now().toString(36);

  const stockOf = async (warehouseId: number) =>
    (
      await db.stock.findUnique({
        where: { articleId_warehouseId: { articleId, warehouseId } },
      })
    )?.quantity ?? 0;

  const allow = async () => undefined;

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
    main = (await db.warehouse.create({ data: { name: `Main ${suffix}` } })).id;
    branch = (await db.warehouse.create({ data: { name: `Branch ${suffix}` } }))
      .id;
    const category = await db.category.create({
      data: { name: `Cables ${suffix}` },
    });
    articleId = (
      await db.article.create({
        data: { code: `INT-${suffix}`, name: "Cable", categoryId: category.id },
      })
    ).id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("books receipts and withdrawals and records the stock after", async () => {
    const receipt = await book(db, {
      type: "RECEIPT",
      articleId,
      warehouseId: main,
      quantity: 10,
      userId,
    });
    expect(receipt.stockAfter).toBe(10);
    const withdrawal = await book(db, {
      type: "WITHDRAWAL",
      articleId,
      warehouseId: main,
      quantity: 3,
      userId,
    });
    expect(withdrawal).toMatchObject({ quantity: -3, stockAfter: 7 });
    expect(await stockOf(main)).toBe(7);
  });

  it("keeps the stock consistent under concurrent withdrawals", async () => {
    const before = await stockOf(main);
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        book(db, {
          type: "WITHDRAWAL",
          articleId,
          warehouseId: main,
          quantity: 1,
          userId,
        }),
      ),
    );
    expect(await stockOf(main)).toBe(before - 20);
    // every booking saw its own, distinct stock level
    const after = results
      .map((result) => result.stockAfter)
      .sort((a, b) => a - b);
    expect(new Set(after).size).toBe(20);
    expect(after[0]).toBe(before - 20);
    // negative stock is allowed and flagged
    expect(results.some((result) => result.negative)).toBe(true);
  });

  describe("pending orders", () => {
    const key = () => ({
      articleId_warehouseId: { articleId, warehouseId: main },
    });
    const orderedAt = new Date("2026-12-01T09:00:00Z");
    const order = (orderedQuantity: number | null, date = orderedAt) =>
      db.stock.update({
        where: key(),
        data: { orderedAt: date, orderedQuantity, orderedById: userId },
      });
    const pending = () =>
      db.stock.findUniqueOrThrow({
        where: key(),
        select: { orderedAt: true, orderedQuantity: true, orderedById: true },
      });
    const receive = (
      quantity: number,
      type: "RECEIPT" | "RETURN" = "RECEIPT",
    ) => book(db, { type, articleId, warehouseId: main, quantity, userId });
    const none = { orderedAt: null, orderedQuantity: null, orderedById: null };

    it("keeps the rest of a partial delivery on order", async () => {
      await order(5);
      const first = await receive(1);
      expect(first.openOrder).toBe(4);
      expect(await pending()).toEqual({
        orderedAt,
        orderedQuantity: 4,
        orderedById: userId,
      });

      const rest = await receive(4);
      expect(rest.openOrder).toBeNull();
      expect(await pending()).toEqual(none);
    });

    it("ends an order without a quantity with the first receipt", async () => {
      await order(null);
      await receive(1);
      expect(await pending()).toEqual(none);
    });

    it("opens the order again when a receipt is reversed", async () => {
      await order(5);
      const first = await receive(2);
      const rest = await receive(3);
      expect(await pending()).toEqual(none);

      await reverse(db, { id: first.id, userId }, allow);
      expect(await pending()).toEqual({
        orderedAt,
        orderedQuantity: 2,
        orderedById: userId,
      });
      await reverse(db, { id: rest.id, userId }, allow);
      expect((await pending()).orderedQuantity).toBe(5);
    });

    it("does not touch a newer order when an old receipt is reversed", async () => {
      await order(1);
      const receipt = await receive(1);
      const later = new Date("2026-12-08T09:00:00Z");
      await order(9, later);
      await reverse(db, { id: receipt.id, userId }, allow);
      expect(await pending()).toMatchObject({
        orderedAt: later,
        orderedQuantity: 9,
      });
    });

    it("is not changed by returned articles", async () => {
      await order(5);
      const result = await receive(3, "RETURN");
      expect(result).toMatchObject({ quantity: 3, openOrder: null });
      expect((await pending()).orderedQuantity).toBe(5);
      await db.stock.update({ where: key(), data: none });
    });
  });

  it("books a return with the person who brought it back", async () => {
    const result = await book(db, {
      type: "RETURN",
      articleId,
      warehouseId: main,
      quantity: 1,
      userId,
      recipientName: "Marketing",
      ticket: "INC-9",
    });
    const row = await db.booking.findUniqueOrThrow({
      where: { id: result.id },
    });
    expect(row).toMatchObject({
      type: "RETURN",
      quantity: 1,
      recipientName: "Marketing",
      ticket: "INC-9",
    });
  });

  it("counts stock with an adjustment of the difference", async () => {
    const result = await adjust(db, {
      articleId,
      warehouseId: main,
      counted: 30,
      comment: "stocktaking",
      userId,
    });
    expect(result.stockAfter).toBe(30);
    expect(await stockOf(main)).toBe(30);
  });

  it("transfers as a linked pair and reverses both halves", async () => {
    const { out, in: into } = await transfer(db, {
      articleId,
      fromWarehouseId: main,
      toWarehouseId: branch,
      quantity: 4,
      userId,
    });
    expect(out.stockAfter).toBe(26);
    expect(into.stockAfter).toBe(4);

    const reversals = await reverse(db, { id: into.id, userId }, allow);
    expect(reversals).toHaveLength(2);
    expect(await stockOf(main)).toBe(30);
    expect(await stockOf(branch)).toBe(0);

    // neither half can be reversed again, nor the reversals themselves
    await expect(reverse(db, { id: out.id, userId }, allow)).rejects.toThrow(
      "ALREADY_REVERSED",
    );
    const authorize = async (
      targets: { type: string; reversedBy: unknown }[],
    ) => {
      if (targets.some((target) => target.type === "REVERSAL")) {
        throw new Error("NOT_REVERSIBLE");
      }
    };
    await expect(
      reverse(db, { id: reversals[0]!.id, userId }, authorize),
    ).rejects.toThrow("NOT_REVERSIBLE");
  });

  it("lets only one of two concurrent reversals win", async () => {
    const booking = await book(db, {
      type: "WITHDRAWAL",
      articleId,
      warehouseId: main,
      quantity: 2,
      userId,
    });
    const settled = await Promise.allSettled([
      reverse(db, { id: booking.id, userId }, allow),
      reverse(db, { id: booking.id, userId }, allow),
    ]);
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stockOf(main)).toBe(30);
  });

  it("stores the recipient as a user or as free text, and the ticket", async () => {
    const toUser = await book(db, {
      type: "WITHDRAWAL",
      articleId,
      warehouseId: main,
      quantity: 1,
      userId,
      recipientUserId: userId,
      // a user wins over the free-text name
      recipientName: "ignored",
      ticket: "INC-1",
    });
    const toName = await book(db, {
      type: "WITHDRAWAL",
      articleId,
      warehouseId: main,
      quantity: 1,
      userId,
      recipientName: "Marketing",
    });
    const rows = await db.booking.findMany({
      where: { id: { in: [toUser.id, toName.id] } },
      orderBy: { id: "asc" },
    });
    expect(rows[0]).toMatchObject({
      recipientUserId: userId,
      recipientName: null,
      ticket: "INC-1",
    });
    expect(rows[1]).toMatchObject({
      recipientUserId: null,
      recipientName: "Marketing",
      ticket: null,
    });
    await expect(
      book(db, {
        type: "WITHDRAWAL",
        articleId,
        warehouseId: main,
        quantity: 1,
        userId,
        recipientUserId: 999_999_999,
      }),
    ).rejects.toThrow();
    await db.booking.deleteMany({
      where: { id: { in: [toUser.id, toName.id] } },
    });
    await db.stock.update({
      where: { articleId_warehouseId: { articleId, warehouseId: main } },
      data: { quantity: { increment: 2 } },
    });
  });

  it("refuses bookings in archived warehouses and of inactive articles", async () => {
    await db.warehouse.update({
      where: { id: branch },
      data: { archived: true },
    });
    await expect(
      book(db, {
        type: "RECEIPT",
        articleId,
        warehouseId: branch,
        quantity: 1,
        userId,
      }),
    ).rejects.toThrow("WAREHOUSE_ARCHIVED");

    await db.article.update({
      where: { id: articleId },
      data: { active: false },
    });
    await expect(
      book(db, {
        type: "WITHDRAWAL",
        articleId,
        warehouseId: main,
        quantity: 1,
        userId,
      }),
    ).rejects.toThrow("ARTICLE_INACTIVE");
    // a manager can still count the remaining stock out
    const result = await adjust(db, {
      articleId,
      warehouseId: main,
      counted: 0,
      comment: "disposed",
      userId,
    });
    expect(result.stockAfter).toBe(0);
  });

  it("journal sums up to the stock", async () => {
    const sums = await db.booking.groupBy({
      by: ["warehouseId"],
      where: { articleId },
      _sum: { quantity: true },
    });
    for (const sum of sums) {
      expect(sum._sum.quantity).toBe(await stockOf(sum.warehouseId));
    }
  });
});
