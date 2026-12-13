import { TRPCError } from "@trpc/server";
import {
  createTRPCRouter,
  operatorProcedure,
  protectedProcedure,
} from "~/server/api/trpc";
import { categoryInput, idInput, updateCategoryInput } from "~/lib/validators";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { withConflict } from "~/server/api/prisma-errors";
import { actorOf, audit } from "~/server/audit";

export const categoryRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const categories = await ctx.db.category.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, _count: { select: { articles: true } } },
    });
    return categories.map(({ _count, ...category }) => ({
      ...category,
      articles: _count.articles,
    }));
  }),

  create: operatorProcedure
    .input(categoryInput)
    .mutation(async ({ ctx, input }) => {
      const category = await withConflict(
        () =>
          ctx.db.category.create({
            data: { name: input.name },
            select: { id: true, name: true },
          }),
        INVENTORY_ERRORS.CATEGORY_NAME_TAKEN,
      );
      await audit(ctx.db, {
        action: "CATEGORY_CREATED",
        actor: actorOf(ctx),
        target: category,
      });
      return category;
    }),

  update: operatorProcedure
    .input(updateCategoryInput)
    .mutation(async ({ ctx, input }) => {
      const category = await withConflict(
        () =>
          ctx.db.category.update({
            where: { id: input.id },
            data: { name: input.name },
            select: { id: true, name: true },
          }),
        INVENTORY_ERRORS.CATEGORY_NAME_TAKEN,
      );
      await audit(ctx.db, {
        action: "CATEGORY_UPDATED",
        actor: actorOf(ctx),
        target: category,
      });
      return category;
    }),

  /** Only categories without articles can be deleted. */
  delete: operatorProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const category = await ctx.db.category.findUnique({
      where: { id: input.id },
      select: { id: true, name: true, _count: { select: { articles: true } } },
    });
    if (!category) throw new TRPCError({ code: "NOT_FOUND" });
    if (category._count.articles > 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: INVENTORY_ERRORS.CATEGORY_IN_USE,
      });
    }
    await ctx.db.category.delete({ where: { id: input.id } });
    await audit(ctx.db, {
      action: "CATEGORY_DELETED",
      actor: actorOf(ctx),
      target: { id: category.id, name: category.name },
    });
    return { id: category.id };
  }),
});
