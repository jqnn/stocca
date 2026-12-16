/**
 * Stocktaking by scan. While a stocktake is open, staff count articles; each
 * count remembers the stock at that moment. Completing it books, per
 * article, the counted quantity minus that stock as an adjustment, so
 * bookings made between counting and completing are kept.
 */
import { BookingType, StocktakeStatus } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import {
  assertBookable,
  inTransaction,
  lockStock,
  post,
  type BookingResult,
  type Db,
} from "~/server/bookings";

function conflict(message: string) {
  return new TRPCError({ code: "CONFLICT", message });
}

/** Loads the stocktake and throws unless it is still open. */
export async function openStocktake(
  tx: {
    stocktake: {
      findUnique(args: {
        where: { id: number };
        select: { id: true; warehouseId: true; status: true };
      }): Promise<{
        id: number;
        warehouseId: number;
        status: StocktakeStatus;
      } | null>;
    };
  },
  id: number,
) {
  const stocktake = await tx.stocktake.findUnique({
    where: { id },
    select: { id: true, warehouseId: true, status: true },
  });
  if (!stocktake) throw new TRPCError({ code: "NOT_FOUND" });
  if (stocktake.status !== StocktakeStatus.OPEN) {
    throw conflict(INVENTORY_ERRORS.STOCKTAKE_CLOSED);
  }
  return stocktake;
}

/** Starts a stocktake; only one per warehouse may be open. */
export function startStocktake(
  db: Db,
  input: { warehouseId: number; comment: string | null; userId: number },
) {
  return inTransaction(db, async (tx) => {
    const warehouse = await tx.warehouse.findUnique({
      where: { id: input.warehouseId },
      select: { archived: true },
    });
    if (!warehouse) throw new TRPCError({ code: "NOT_FOUND" });
    if (warehouse.archived) {
      throw conflict(INVENTORY_ERRORS.WAREHOUSE_ARCHIVED);
    }
    // lock the warehouse row, so two starts cannot both see "none open"
    await tx.warehouse.update({
      where: { id: input.warehouseId },
      data: { archived: false },
    });
    const open = await tx.stocktake.count({
      where: { warehouseId: input.warehouseId, status: StocktakeStatus.OPEN },
    });
    if (open > 0) throw conflict(INVENTORY_ERRORS.STOCKTAKE_OPEN_EXISTS);
    return tx.stocktake.create({
      data: {
        warehouseId: input.warehouseId,
        comment: input.comment,
        createdById: input.userId,
      },
      select: { id: true, warehouseId: true },
    });
  });
}

/**
 * Records a count. `add` adds to an earlier count of the article (scanning
 * the same label again), `set` replaces it.
 */
export function countArticle(
  db: Db,
  input: {
    stocktakeId: number;
    articleId: number;
    quantity: number;
    mode: "set" | "add";
    userId: number;
  },
) {
  return inTransaction(db, async (tx) => {
    const stocktake = await openStocktake(tx, input.stocktakeId);
    const article = await tx.article.findUnique({
      where: { id: input.articleId },
      select: { id: true },
    });
    if (!article) throw new TRPCError({ code: "NOT_FOUND" });
    const stock = await tx.stock.findUnique({
      where: {
        articleId_warehouseId: {
          articleId: input.articleId,
          warehouseId: stocktake.warehouseId,
        },
      },
      select: { quantity: true },
    });
    const key = {
      stocktakeId_articleId: {
        stocktakeId: input.stocktakeId,
        articleId: input.articleId,
      },
    };
    const previous = await tx.stocktakeItem.findUnique({
      where: key,
      select: { counted: true },
    });
    const counted =
      input.mode === "add"
        ? (previous?.counted ?? 0) + input.quantity
        : input.quantity;
    const data = {
      counted,
      stockAtCount: stock?.quantity ?? 0,
      countedById: input.userId,
    };
    return tx.stocktakeItem.upsert({
      where: key,
      create: {
        stocktakeId: input.stocktakeId,
        articleId: input.articleId,
        ...data,
      },
      update: data,
      select: { articleId: true, counted: true, stockAtCount: true },
    });
  });
}

export type StocktakeOutcome = {
  /** Adjustments booked. */
  adjustments: BookingResult[];
  /** Articles counted, including those set to 0 as uncounted. */
  counted: number;
};

/**
 * Completes the stocktake: books the differences as adjustments and closes
 * it. With `zeroUncounted`, articles with stock in the warehouse that were
 * not counted are counted as 0 (a full stocktake).
 */
export function completeStocktake(
  db: Db,
  input: {
    id: number;
    comment: string;
    zeroUncounted: boolean;
    userId: number;
  },
): Promise<StocktakeOutcome> {
  return inTransaction(db, async (tx) => {
    const stocktake = await openStocktake(tx, input.id);
    // closing first makes a concurrent completion fail instead of booking twice
    const closed = await tx.stocktake.updateMany({
      where: { id: input.id, status: StocktakeStatus.OPEN },
      data: {
        status: StocktakeStatus.COMPLETED,
        closedAt: new Date(),
        closedById: input.userId,
      },
    });
    if (closed.count === 0) throw conflict(INVENTORY_ERRORS.STOCKTAKE_CLOSED);

    const items = await tx.stocktakeItem.findMany({
      where: { stocktakeId: input.id },
      select: { articleId: true, counted: true, stockAtCount: true },
      orderBy: { articleId: "asc" },
    });
    const lines = items.map((item) => ({
      articleId: item.articleId,
      delta: item.counted - item.stockAtCount,
    }));

    if (input.zeroUncounted) {
      const uncounted = await tx.stock.findMany({
        where: {
          warehouseId: stocktake.warehouseId,
          quantity: { not: 0 },
          articleId: { notIn: items.map((item) => item.articleId) },
        },
        select: { articleId: true },
        orderBy: { articleId: "asc" },
      });
      for (const { articleId } of uncounted) {
        const current = await lockStock(tx, articleId, stocktake.warehouseId);
        await tx.stocktakeItem.create({
          data: {
            stocktakeId: input.id,
            articleId,
            counted: 0,
            stockAtCount: current.quantity,
            countedById: input.userId,
          },
        });
        lines.push({ articleId, delta: -current.quantity });
      }
    }

    const adjustments: BookingResult[] = [];
    for (const line of lines) {
      if (line.delta === 0) continue;
      // deactivated articles may still be counted out
      await assertBookable(tx, line.articleId, [stocktake.warehouseId], {
        allowInactiveArticle: true,
      });
      adjustments.push(
        await post(tx, {
          type: BookingType.ADJUSTMENT,
          articleId: line.articleId,
          warehouseId: stocktake.warehouseId,
          quantity: line.delta,
          comment: input.comment,
          userId: input.userId,
          stocktakeId: input.id,
        }),
      );
    }
    return { adjustments, counted: lines.length };
  });
}
