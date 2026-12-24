import { StocktakeStatus, WarehouseRole } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import {
  assertWarehouseRole,
  createTRPCRouter,
  protectedProcedure,
  publicUserSelect,
} from "~/server/api/trpc";
import {
  completeStocktakeInput,
  countInput,
  idInput,
  startStocktakeInput,
  stocktakeItemInput,
  stocktakeListInput,
} from "~/lib/validators";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { actorOf, audit } from "~/server/audit";
import {
  completeStocktake,
  countArticle,
  openStocktake,
  startStocktake,
} from "~/server/stocktake";
import { emitBookingEvents, emitEvent } from "~/server/webhooks";

const articleSelect = {
  id: true,
  code: true,
  name: true,
  unit: true,
  active: true,
} as const;

/** Audit target of a stocktake: its warehouse. */
async function warehouseTarget(
  ctx: Parameters<typeof assertWarehouseRole>[0],
  warehouseId: number,
) {
  const warehouse = await ctx.db.warehouse.findUnique({
    where: { id: warehouseId },
    select: { name: true },
  });
  return { id: warehouseId, name: warehouse?.name ?? null };
}

async function loadStocktake(
  ctx: Parameters<typeof assertWarehouseRole>[0],
  id: number,
) {
  const stocktake = await ctx.db.stocktake.findUnique({
    where: { id },
    include: {
      warehouse: { select: { id: true, name: true } },
      createdBy: { select: publicUserSelect },
      closedBy: { select: publicUserSelect },
    },
  });
  if (!stocktake) throw new TRPCError({ code: "NOT_FOUND" });
  return stocktake;
}

export const stocktakeRouter = createTRPCRouter({
  /** Stocktakes of a warehouse, newest first. */
  list: protectedProcedure
    .input(stocktakeListInput)
    .query(async ({ ctx, input }) => {
      const role = await assertWarehouseRole(
        ctx,
        input.warehouseId,
        WarehouseRole.READER,
      );
      const rows = await ctx.db.stocktake.findMany({
        where: { warehouseId: input.warehouseId },
        orderBy: { id: "desc" },
        take: 100,
        include: {
          createdBy: { select: publicUserSelect },
          closedBy: { select: publicUserSelect },
          _count: { select: { items: true } },
        },
      });
      // not via `_count`: Prisma would count the bookings of all stocktakes
      const bookings = await ctx.db.booking.groupBy({
        by: ["stocktakeId"],
        where: { stocktakeId: { in: rows.map((row) => row.id) } },
        _count: { _all: true },
      });
      const bookingsOf = new Map(
        bookings.map((row) => [row.stocktakeId, row._count._all]),
      );
      return {
        role,
        rows: rows.map((row) => ({
          ...row,
          _count: { ...row._count, bookings: bookingsOf.get(row.id) ?? 0 },
        })),
      };
    }),

  /** For the page's "not found" check, without loading every count. */
  exists: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const found = await ctx.db.stocktake.count({ where: { id: input.id } });
    return found > 0;
  }),

  /**
   * The stocktake with its counts, the current stock of each counted
   * article and the articles with stock that are not counted yet.
   */
  get: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const stocktake = await loadStocktake(ctx, input.id);
    const role = await assertWarehouseRole(
      ctx,
      stocktake.warehouseId,
      WarehouseRole.READER,
    );
    const items = await ctx.db.stocktakeItem.findMany({
      where: { stocktakeId: stocktake.id },
      orderBy: { updatedAt: "desc" },
      select: {
        counted: true,
        stockAtCount: true,
        updatedAt: true,
        countedBy: { select: publicUserSelect },
        article: { select: articleSelect },
      },
    });
    const countedIds = new Set(items.map((item) => item.article.id));
    const stocks = await ctx.db.stock.findMany({
      where: { warehouseId: stocktake.warehouseId },
      select: {
        articleId: true,
        quantity: true,
        location: true,
        article: { select: articleSelect },
      },
    });
    const stockOf = new Map(stocks.map((stock) => [stock.articleId, stock]));
    const uncounted =
      stocktake.status === StocktakeStatus.OPEN
        ? stocks
            .filter(
              (stock) =>
                stock.quantity !== 0 && !countedIds.has(stock.articleId),
            )
            .map((stock) => ({
              article: stock.article,
              quantity: stock.quantity,
              location: stock.location,
            }))
            .sort((a, b) => a.article.name.localeCompare(b.article.name))
        : [];
    return {
      ...stocktake,
      role,
      items: items.map((item) => ({
        ...item,
        location: stockOf.get(item.article.id)?.location ?? null,
        currentStock: stockOf.get(item.article.id)?.quantity ?? 0,
        difference: item.counted - item.stockAtCount,
      })),
      uncounted,
    };
  }),

  /** Starts a stocktake (managers). */
  start: protectedProcedure
    .input(startStocktakeInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.MANAGER);
      const stocktake = await startStocktake(ctx.db, {
        ...input,
        userId: ctx.user.id,
      });
      await audit(ctx.db, {
        action: "STOCKTAKE_STARTED",
        actor: actorOf(ctx),
        target: await warehouseTarget(ctx, input.warehouseId),
        warehouse: { id: input.warehouseId },
        details: { stocktakeId: stocktake.id },
      });
      return stocktake;
    }),

  /** Records a count (staff). */
  count: protectedProcedure
    .input(countInput)
    .mutation(async ({ ctx, input }) => {
      const stocktake = await openStocktake(ctx.db, input.stocktakeId);
      await assertWarehouseRole(
        ctx,
        stocktake.warehouseId,
        WarehouseRole.STAFF,
      );
      return countArticle(ctx.db, { ...input, userId: ctx.user.id });
    }),

  /** Removes a count, e.g. a wrongly scanned article (staff). */
  removeItem: protectedProcedure
    .input(stocktakeItemInput)
    .mutation(async ({ ctx, input }) => {
      const stocktake = await openStocktake(ctx.db, input.stocktakeId);
      await assertWarehouseRole(
        ctx,
        stocktake.warehouseId,
        WarehouseRole.STAFF,
      );
      await ctx.db.stocktakeItem.deleteMany({ where: input });
      return { ok: true };
    }),

  /** Books the differences and closes the stocktake (managers). */
  complete: protectedProcedure
    .input(completeStocktakeInput)
    .mutation(async ({ ctx, input }) => {
      const stocktake = await openStocktake(ctx.db, input.id);
      await assertWarehouseRole(
        ctx,
        stocktake.warehouseId,
        WarehouseRole.MANAGER,
      );
      const outcome = await completeStocktake(ctx.db, {
        ...input,
        userId: ctx.user.id,
      });
      await audit(ctx.db, {
        action: "STOCKTAKE_COMPLETED",
        actor: actorOf(ctx),
        target: await warehouseTarget(ctx, stocktake.warehouseId),
        warehouse: { id: stocktake.warehouseId },
        details: {
          stocktakeId: input.id,
          counted: outcome.counted,
          adjustments: outcome.adjustments.length,
        },
      });
      emitEvent(ctx.db, "stocktake.completed", {
        stocktakeId: input.id,
        warehouseId: stocktake.warehouseId,
        counted: outcome.counted,
        adjustments: outcome.adjustments.map((booking) => ({
          bookingId: booking.id,
          articleId: booking.articleId,
          quantity: booking.quantity,
          stockAfter: booking.stockAfter,
        })),
      });
      emitBookingEvents(ctx.db, outcome.adjustments);
      return {
        counted: outcome.counted,
        adjustments: outcome.adjustments.length,
      };
    }),

  /** Discards the stocktake without booking anything (managers). */
  cancel: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const stocktake = await openStocktake(ctx.db, input.id);
    await assertWarehouseRole(
      ctx,
      stocktake.warehouseId,
      WarehouseRole.MANAGER,
    );
    const { count } = await ctx.db.stocktake.updateMany({
      where: { id: input.id, status: StocktakeStatus.OPEN },
      data: {
        status: StocktakeStatus.CANCELLED,
        closedAt: new Date(),
        closedById: ctx.user.id,
      },
    });
    if (count === 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: INVENTORY_ERRORS.STOCKTAKE_CLOSED,
      });
    }
    await audit(ctx.db, {
      action: "STOCKTAKE_CANCELLED",
      actor: actorOf(ctx),
      target: await warehouseTarget(ctx, stocktake.warehouseId),
      warehouse: { id: stocktake.warehouseId },
      details: { stocktakeId: input.id },
    });
    return { ok: true };
  }),
});
