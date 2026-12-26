import { WarehouseRole } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import {
  assertWarehouseRole,
  createTRPCRouter,
  getWarehouseRoles,
  hasWarehouseRole,
  protectedProcedure,
  publicUserSelect,
  roleIn,
} from "~/server/api/trpc";
import { inTransaction } from "~/server/bookings";
import {
  clearOrderedInput,
  markOrderedInput,
  reorderListInput,
  stockAtInput,
  stockListInput,
  stockPageInput,
  updateManyStockSettingsInput,
  updateStockSettingsInput,
} from "~/lib/validators";
import {
  loadReorderList,
  loadStockAt,
  loadStockList,
  loadStockPage,
  loadSurplus,
} from "~/server/stock-queries";

export const stockRouter = createTRPCRouter({
  /**
   * Stock list: one row per article, with the quantity in the chosen
   * warehouse, or one column per warehouse when none is chosen.
   */
  list: protectedProcedure
    .input(stockListInput)
    .query(async ({ ctx, input }) => {
      if (input.warehouseId) {
        await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.READER);
      }
      return loadStockList(ctx.db, input);
    }),

  /** The stock list page by page, for the website. */
  page: protectedProcedure
    .input(stockPageInput)
    .query(async ({ ctx, input }) => {
      if (input.warehouseId) {
        await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.READER);
      }
      return loadStockPage(ctx.db, input);
    }),

  /** The stock at the end of a past day, from the bookings until then. */
  at: protectedProcedure.input(stockAtInput).query(async ({ ctx, input }) => {
    if (input.warehouseId) {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.READER);
    }
    return loadStockAt(ctx.db, input);
  }),

  /**
   * Articles below their minimum in the warehouse and open orders. `transfers`
   * are the warehouses that could help out instead of a new order.
   */
  reorderList: protectedProcedure
    .input(reorderListInput)
    .query(async ({ ctx, input }) => {
      const role = await assertWarehouseRole(
        ctx,
        input.warehouseId,
        WarehouseRole.READER,
      );
      const rows = await loadReorderList(ctx.db, input.warehouseId);
      const [surplus, roles] = await Promise.all([
        loadSurplus(
          ctx.db,
          input.warehouseId,
          rows.filter((row) => row.needed).map((row) => row.article.id),
        ),
        getWarehouseRoles(ctx),
      ]);
      const canBook = (id: number) =>
        hasWarehouseRole(roleIn(roles, id), WarehouseRole.STAFF);
      return {
        role,
        rows: rows.map((row) => ({
          ...row,
          transfers: (surplus.get(row.article.id) ?? []).map((entry) => ({
            ...entry,
            canTransfer:
              canBook(input.warehouseId) && canBook(entry.warehouse.id),
          })),
        })),
      };
    }),

  /** Minimum and location of an article in a warehouse (managers). */
  updateSettings: protectedProcedure
    .input(updateStockSettingsInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.MANAGER);
      const { articleId, warehouseId, ...data } = input;
      return ctx.db.stock.upsert({
        where: { articleId_warehouseId: { articleId, warehouseId } },
        create: { articleId, warehouseId, ...data },
        update: data,
        select: {
          articleId: true,
          warehouseId: true,
          minQuantity: true,
          targetQuantity: true,
          location: true,
        },
      });
    }),

  /** The same for many articles at once: all rows are saved, or none. */
  updateManySettings: protectedProcedure
    .input(updateManyStockSettingsInput)
    .mutation(async ({ ctx, input }) => {
      const { warehouseId } = input;
      await assertWarehouseRole(ctx, warehouseId, WarehouseRole.MANAGER);
      // a fixed order, so two saves cannot deadlock
      const rows = [...input.rows].sort((a, b) => a.articleId - b.articleId);
      const found = await ctx.db.article.count({
        where: { id: { in: rows.map((row) => row.articleId) } },
      });
      if (found !== rows.length) throw new TRPCError({ code: "NOT_FOUND" });
      // like a booking, so that others can book the same articles meanwhile
      await inTransaction(ctx.db, async (tx) => {
        for (const { articleId, ...data } of rows) {
          await tx.stock.upsert({
            where: { articleId_warehouseId: { articleId, warehouseId } },
            create: { articleId, warehouseId, ...data },
            update: data,
            select: { articleId: true },
          });
        }
      });
      return { updated: rows.length };
    }),

  /** Marks a reorder as placed; goods receipts lower the open quantity. */
  markOrdered: protectedProcedure
    .input(markOrderedInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.STAFF);
      const { articleId, warehouseId } = input;
      const data = {
        orderedQuantity: input.quantity,
        orderedAt: new Date(),
        orderedById: ctx.user.id,
      };
      return ctx.db.stock.upsert({
        where: { articleId_warehouseId: { articleId, warehouseId } },
        create: { articleId, warehouseId, ...data },
        update: data,
        select: {
          orderedQuantity: true,
          orderedAt: true,
          orderedBy: { select: publicUserSelect },
        },
      });
    }),

  clearOrdered: protectedProcedure
    .input(clearOrderedInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.STAFF);
      await ctx.db.stock.updateMany({
        where: { articleId: input.articleId, warehouseId: input.warehouseId },
        data: { orderedQuantity: null, orderedAt: null, orderedById: null },
      });
      return { ok: true };
    }),
});
