import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import {
  setActiveWarehouseInput,
  setLowStockDigestInput,
} from "~/lib/validators";

/** The signed-in user's own preferences. */
export const profileRouter = createTRPCRouter({
  get: protectedProcedure.query(async ({ ctx }) => {
    const user = await ctx.db.user.findUniqueOrThrow({
      where: { id: ctx.user.id },
      select: {
        email: true,
        lowStockDigest: true,
        activeWarehouse: { select: { id: true, name: true, archived: true } },
      },
    });
    const { activeWarehouse, ...rest } = user;
    return {
      ...rest,
      // archived warehouses cannot be booked in
      activeWarehouseId:
        activeWarehouse && !activeWarehouse.archived
          ? activeWarehouse.id
          : null,
    };
  }),

  setActiveWarehouse: protectedProcedure
    .input(setActiveWarehouseInput)
    .mutation(async ({ ctx, input }) => {
      if (input.warehouseId) {
        const warehouse = await ctx.db.warehouse.findUnique({
          where: { id: input.warehouseId },
          select: { archived: true },
        });
        if (!warehouse || warehouse.archived) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
      }
      await ctx.db.user.update({
        where: { id: ctx.user.id },
        data: { activeWarehouseId: input.warehouseId },
      });
      return { activeWarehouseId: input.warehouseId };
    }),

  setLowStockDigest: protectedProcedure
    .input(setLowStockDigestInput)
    .mutation(async ({ ctx, input }) => {
      await ctx.db.user.update({
        where: { id: ctx.user.id },
        data: { lowStockDigest: input.enabled },
      });
      return { lowStockDigest: input.enabled };
    }),
});
