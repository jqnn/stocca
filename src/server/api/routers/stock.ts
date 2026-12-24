import { WarehouseRole } from "@prisma/client";
import {
  assertWarehouseRole,
  createTRPCRouter,
  protectedProcedure,
  publicUserSelect,
} from "~/server/api/trpc";
import {
  clearOrderedInput,
  markOrderedInput,
  reorderListInput,
  stockListInput,
  stockPageInput,
  updateStockSettingsInput,
} from "~/lib/validators";
import {
  loadReorderList,
  loadStockList,
  loadStockPage,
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

  /** Articles below their minimum in the warehouse, ordered ones included. */
  reorderList: protectedProcedure
    .input(reorderListInput)
    .query(async ({ ctx, input }) => {
      const role = await assertWarehouseRole(
        ctx,
        input.warehouseId,
        WarehouseRole.READER,
      );
      return { role, rows: await loadReorderList(ctx.db, input.warehouseId) };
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

  /** Marks a reorder as placed; the next goods receipt clears it. */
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
