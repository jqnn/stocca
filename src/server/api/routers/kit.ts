import { randomUUID } from "node:crypto";
import { type Prisma, WarehouseRole } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import {
  assertWarehouseRole,
  createTRPCRouter,
  getWarehouseRoles,
  operatorProcedure,
  protectedProcedure,
  roleIn,
} from "~/server/api/trpc";
import {
  bookKitInput,
  idInput,
  kitByCodeInput,
  kitInput,
  kitListInput,
  setKitActiveInput,
  setKitItemInput,
  updateKitInput,
} from "~/lib/validators";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { getSettings } from "~/server/settings";
import { actorOf, audit } from "~/server/audit";
import { canStillUndo } from "~/server/bookings";
import { bookKit, kitCode, kitsAvailable } from "~/server/kits";
import { loadReserved, withReserved } from "~/server/reservations";
import { emitBookingEvents } from "~/server/webhooks";

const itemSelect = {
  quantity: true,
  article: {
    select: { id: true, code: true, name: true, unit: true, active: true },
  },
} satisfies Prisma.KitItemSelect;

export const kitRouter = createTRPCRouter({
  list: protectedProcedure.input(kitListInput).query(({ ctx, input }) =>
    ctx.db.kit.findMany({
      where: {
        ...(!input.includeInactive && { active: true }),
        ...(input.search && {
          OR: [
            { name: { contains: input.search } },
            { code: { contains: input.search } },
          ],
        }),
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        active: true,
        _count: { select: { items: true } },
      },
    }),
  ),

  /**
   * The kit with its articles and, per warehouse, how many complete kits
   * the available stock allows.
   */
  get: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const kit = await ctx.db.kit.findUnique({
      where: { id: input.id },
      include: {
        items: { select: itemSelect, orderBy: { article: { name: "asc" } } },
      },
    });
    if (!kit) throw new TRPCError({ code: "NOT_FOUND" });
    const articleIds = kit.items.map((item) => item.article.id);
    const [warehouses, stocks, reserved, roles] = await Promise.all([
      ctx.db.warehouse.findMany({
        where: { archived: false },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      ctx.db.stock.findMany({
        where: { articleId: { in: articleIds } },
        select: { articleId: true, warehouseId: true, quantity: true },
      }),
      loadReserved(ctx.db, { articleIds }),
      getWarehouseRoles(ctx),
    ]);
    const quantityOf = (articleId: number, warehouseId: number) =>
      stocks.find(
        (stock) =>
          stock.articleId === articleId && stock.warehouseId === warehouseId,
      )?.quantity ?? 0;
    const lines = kit.items.map((item) => ({
      articleId: item.article.id,
      quantity: item.quantity,
    }));
    return {
      ...kit,
      canEdit: ctx.user.role !== "USER",
      warehouses: warehouses.map((warehouse) => ({
        ...warehouse,
        role: roleIn(roles, warehouse.id),
        kits: kitsAvailable(
          lines,
          (articleId) =>
            quantityOf(articleId, warehouse.id) -
            reserved.of(articleId, warehouse.id),
        ),
      })),
    };
  }),

  /** Scan lookup of a kit by its barcode; null if no kit has the code. */
  byCode: protectedProcedure
    .input(kitByCodeInput)
    .query(async ({ ctx, input }) => {
      const kit = await ctx.db.kit.findUnique({
        where: { code: input.code },
        select: {
          id: true,
          code: true,
          name: true,
          active: true,
          items: { select: itemSelect, orderBy: { article: { name: "asc" } } },
        },
      });
      if (!kit) return null;
      const articleIds = kit.items.map((item) => item.article.id);
      const [stocks, reserved] = input.warehouseId
        ? await Promise.all([
            ctx.db.stock.findMany({
              where: {
                warehouseId: input.warehouseId,
                articleId: { in: articleIds },
              },
              select: { articleId: true, quantity: true, location: true },
            }),
            loadReserved(ctx.db, {
              warehouseId: input.warehouseId,
              articleIds,
            }),
          ])
        : [[], null];
      return {
        ...kit,
        items: kit.items.map((item) => {
          const stock = stocks.find((row) => row.articleId === item.article.id);
          return {
            ...item,
            stock: stock?.quantity ?? 0,
            location: stock?.location ?? null,
            reserved:
              reserved && input.warehouseId
                ? reserved.of(item.article.id, input.warehouseId)
                : 0,
          };
        }),
      };
    }),

  create: operatorProcedure.input(kitInput).mutation(async ({ ctx, input }) => {
    const kit = await ctx.db.$transaction(async (tx) => {
      const created = await tx.kit.create({
        // placeholder until the id is known
        data: { ...input, code: randomUUID(), createdById: ctx.user.id },
        select: { id: true },
      });
      const code = kitCode(created.id);
      // an article created with a scanned foreign code could have it
      if (
        await tx.article.findUnique({ where: { code }, select: { id: true } })
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: INVENTORY_ERRORS.CODE_TAKEN,
        });
      }
      return tx.kit.update({
        where: { id: created.id },
        data: { code },
        select: { id: true, code: true, name: true },
      });
    });
    await audit(ctx.db, {
      action: "KIT_CREATED",
      actor: actorOf(ctx),
      target: { id: kit.id, name: `${kit.code} ${kit.name}` },
    });
    return kit;
  }),

  update: operatorProcedure
    .input(updateKitInput)
    .mutation(async ({ ctx, input }) => {
      const { id, ...data } = input;
      const kit = await ctx.db.kit.update({
        where: { id },
        data,
        select: { id: true, code: true, name: true },
      });
      await audit(ctx.db, {
        action: "KIT_UPDATED",
        actor: actorOf(ctx),
        target: { id: kit.id, name: `${kit.code} ${kit.name}` },
      });
      return kit;
    }),

  setActive: operatorProcedure
    .input(setKitActiveInput)
    .mutation(async ({ ctx, input }) => {
      const kit = await ctx.db.kit.update({
        where: { id: input.id },
        data: { active: input.active },
        select: { id: true, code: true, name: true, active: true },
      });
      await audit(ctx.db, {
        action: input.active ? "KIT_ACTIVATED" : "KIT_DEACTIVATED",
        actor: actorOf(ctx),
        target: { id: kit.id, name: `${kit.code} ${kit.name}` },
      });
      return kit;
    }),

  /** Sets the pieces of an article in the kit; 0 removes it. */
  setItem: operatorProcedure
    .input(setKitItemInput)
    .mutation(async ({ ctx, input }) => {
      const key = { kitId: input.kitId, articleId: input.articleId };
      if (input.quantity === 0) {
        await ctx.db.kitItem.deleteMany({ where: key });
      } else {
        const article = await ctx.db.article.findUnique({
          where: { id: input.articleId },
          select: { id: true },
        });
        if (!article) throw new TRPCError({ code: "NOT_FOUND" });
        await ctx.db.kitItem.upsert({
          where: { kitId_articleId: key },
          create: { ...key, quantity: input.quantity },
          update: { quantity: input.quantity },
        });
      }
      const kit = await ctx.db.kit.update({
        where: { id: input.kitId },
        data: { updatedAt: new Date() },
        select: { id: true, code: true, name: true },
      });
      await audit(ctx.db, {
        action: "KIT_UPDATED",
        actor: actorOf(ctx),
        target: { id: kit.id, name: `${kit.code} ${kit.name}` },
        details: { articleId: input.articleId, quantity: input.quantity },
      });
      return { ok: true };
    }),

  /** Withdraws or receives kits: one booking per article (STAFF). */
  book: protectedProcedure
    .input(bookKitInput)
    .mutation(async ({ ctx, input }) => {
      const role = await assertWarehouseRole(
        ctx,
        input.warehouseId,
        WarehouseRole.STAFF,
      );
      const settings = await getSettings(ctx.db);
      const results = await bookKit(ctx.db, {
        ...input,
        userId: ctx.user.id,
      });
      emitBookingEvents(ctx.db, results);
      const createdAt = results[0]?.createdAt ?? new Date();
      return {
        bookings: await withReserved(ctx.db, results),
        canUndo:
          hasWarehouseRole(role, WarehouseRole.MANAGER) ||
          canStillUndo(createdAt, settings.reversalWindowMinutes),
      };
    }),
});
