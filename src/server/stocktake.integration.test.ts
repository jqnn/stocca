/**
 * Stocktaking against a real MySQL/MariaDB. Runs only with TEST_DATABASE_URL
 * (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { book } from "~/server/bookings";
import {
  completeStocktake,
  countArticle,
  startStocktake,
} from "~/server/stocktake";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("stocktaking (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const suffix = `st${Date.now().toString(36)}`;
  let userId: number;
  let warehouseId: number;
  let cable: number;
  let toner: number;
  let mouse: number;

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
      await db.warehouse.create({ data: { name: `Count ${suffix}` } })
    ).id;
    const category = await db.category.create({
      data: { name: `Count ${suffix}` },
    });
    const create = async (name: string) =>
      (
        await db.article.create({
          data: { code: `${suffix}-${name}`, name, categoryId: category.id },
        })
      ).id;
    cable = await create("cable");
    toner = await create("toner");
    mouse = await create("mouse");
    for (const [articleId, quantity] of [
      [cable, 10],
      [toner, 5],
      [mouse, 3],
    ] as const) {
      await book(db, {
        type: "INITIAL",
        articleId,
        warehouseId,
        quantity,
        userId,
      });
    }
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("books the differences and keeps bookings made after counting", async () => {
    const { id } = await startStocktake(db, {
      warehouseId,
      comment: null,
      userId,
    });
    await expect(
      startStocktake(db, { warehouseId, comment: null, userId }),
    ).rejects.toThrow("STOCKTAKE_OPEN_EXISTS");

    // scanned three times, then corrected by hand to 8
    for (let scan = 0; scan < 3; scan++) {
      await countArticle(db, {
        stocktakeId: id,
        articleId: cable,
        quantity: 1,
        mode: "add",
        userId,
      });
    }
    const cableCount = await countArticle(db, {
      stocktakeId: id,
      articleId: cable,
      quantity: 8,
      mode: "set",
      userId,
    });
    expect(cableCount).toMatchObject({ counted: 8, stockAtCount: 10 });
    await countArticle(db, {
      stocktakeId: id,
      articleId: toner,
      quantity: 5,
      mode: "set",
      userId,
    });
    // a withdrawal after counting must survive the stocktake
    await book(db, {
      type: "WITHDRAWAL",
      articleId: cable,
      warehouseId,
      quantity: 2,
      userId,
    });

    const outcome = await completeStocktake(db, {
      id,
      comment: "annual",
      zeroUncounted: true,
      userId,
    });
    // cable −2, mouse uncounted → −3, toner unchanged
    expect(outcome.counted).toBe(3);
    expect(outcome.adjustments).toHaveLength(2);
    expect(await stockOf(cable)).toBe(6);
    expect(await stockOf(toner)).toBe(5);
    expect(await stockOf(mouse)).toBe(0);

    const adjustments = await db.booking.findMany({
      where: { stocktakeId: id },
    });
    expect(adjustments.every((row) => row.type === "ADJUSTMENT")).toBe(true);
    expect(adjustments.every((row) => row.comment === "annual")).toBe(true);

    await expect(
      completeStocktake(db, {
        id,
        comment: "again",
        zeroUncounted: false,
        userId,
      }),
    ).rejects.toThrow("STOCKTAKE_CLOSED");
    await expect(
      countArticle(db, {
        stocktakeId: id,
        articleId: toner,
        quantity: 1,
        mode: "add",
        userId,
      }),
    ).rejects.toThrow("STOCKTAKE_CLOSED");
  });

  it("leaves uncounted articles alone for a partial stocktake", async () => {
    const { id } = await startStocktake(db, {
      warehouseId,
      comment: "shelf 3",
      userId,
    });
    await countArticle(db, {
      stocktakeId: id,
      articleId: toner,
      quantity: 7,
      mode: "set",
      userId,
    });
    const outcome = await completeStocktake(db, {
      id,
      comment: "shelf 3",
      zeroUncounted: false,
      userId,
    });
    expect(outcome.adjustments).toHaveLength(1);
    expect(await stockOf(toner)).toBe(7);
    expect(await stockOf(cable)).toBe(6);
  });
});
