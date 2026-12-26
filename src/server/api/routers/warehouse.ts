import { Role, WarehouseRole } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  assertWarehouseRole,
  createTRPCRouter,
  getWarehouseRoles,
  protectedProcedure,
  publicUserSelect,
  roleIn,
} from "~/server/api/trpc";
import {
  idInput,
  setWarehouseArchivedInput,
  setWarehouseMemberInput,
  updateWarehouseInput,
  warehouseInput,
} from "~/lib/validators";
import { hasGlobalRole } from "~/lib/settings";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { getSettings } from "~/server/settings";
import { withConflict } from "~/server/api/prisma-errors";
import { actorOf, audit } from "~/server/audit";
import { loadReserved } from "~/server/reservations";
import { belowOnHand, belowThroughReservations } from "~/server/stock-queries";

const listInput = z
  .object({ includeArchived: z.boolean().default(false) })
  .prefault({});

export const warehouseRouter = createTRPCRouter({
  /** Every warehouse with the caller's role; archived ones on request. */
  list: protectedProcedure.input(listInput).query(async ({ ctx, input }) => {
    const reserved = await loadReserved(ctx.db);
    const activeArticle = { article: { active: true } };
    const [warehouses, roles, below, belowReserved] = await Promise.all([
      ctx.db.warehouse.findMany({
        where: input.includeArchived ? {} : { archived: false },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          description: true,
          archived: true,
          _count: {
            select: { stocks: { where: { quantity: { not: 0 } } } },
          },
        },
      }),
      getWarehouseRoles(ctx),
      ctx.db.stock.groupBy({
        by: ["warehouseId"],
        where: { ...belowOnHand(ctx.db), ...activeArticle },
        _count: { _all: true },
      }),
      belowThroughReservations(ctx.db, reserved, activeArticle),
    ]);
    const belowByWarehouse = new Map(
      below.map((row) => [row.warehouseId, row._count._all]),
    );
    for (const { warehouseId } of belowReserved) {
      belowByWarehouse.set(
        warehouseId,
        (belowByWarehouse.get(warehouseId) ?? 0) + 1,
      );
    }
    return warehouses.map(({ _count, ...warehouse }) => ({
      ...warehouse,
      role: roleIn(roles, warehouse.id),
      articlesInStock: _count.stocks,
      belowMinimum: belowByWarehouse.get(warehouse.id) ?? 0,
    }));
  }),

  get: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const role = await assertWarehouseRole(ctx, input.id, WarehouseRole.READER);
    const warehouse = await ctx.db.warehouse.findUniqueOrThrow({
      where: { id: input.id },
      select: {
        id: true,
        name: true,
        description: true,
        archived: true,
        createdAt: true,
        createdBy: { select: publicUserSelect },
      },
    });
    return { ...warehouse, role };
  }),

  /** Whether the caller may create warehouses (see the admin settings). */
  canCreate: protectedProcedure.query(async ({ ctx }) => {
    const settings = await getSettings(ctx.db);
    return hasGlobalRole(ctx.user.role, settings.warehouseCreationRole);
  }),

  /** Creates a warehouse; the creator becomes its manager. */
  create: protectedProcedure
    .input(warehouseInput)
    .mutation(async ({ ctx, input }) => {
      const settings = await getSettings(ctx.db);
      if (!hasGlobalRole(ctx.user.role, settings.warehouseCreationRole)) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      const warehouse = await withConflict(
        () =>
          ctx.db.warehouse.create({
            data: {
              name: input.name,
              description: input.description,
              createdById: ctx.user.id,
              members: {
                create: { userId: ctx.user.id, role: WarehouseRole.MANAGER },
              },
            },
            select: { id: true, name: true },
          }),
        INVENTORY_ERRORS.WAREHOUSE_NAME_TAKEN,
      );
      await audit(ctx.db, {
        action: "WAREHOUSE_CREATED",
        actor: actorOf(ctx),
        target: { id: warehouse.id, name: warehouse.name },
        warehouse,
      });
      return warehouse;
    }),

  update: protectedProcedure
    .input(updateWarehouseInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.id, WarehouseRole.MANAGER);
      const warehouse = await withConflict(
        () =>
          ctx.db.warehouse.update({
            where: { id: input.id },
            data: { name: input.name, description: input.description },
            select: { id: true, name: true },
          }),
        INVENTORY_ERRORS.WAREHOUSE_NAME_TAKEN,
      );
      await audit(ctx.db, {
        action: "WAREHOUSE_UPDATED",
        actor: actorOf(ctx),
        target: { id: warehouse.id, name: warehouse.name },
        warehouse,
      });
      return warehouse;
    }),

  /**
   * Archives (or restores) a warehouse. Only possible while all its stock is
   * zero; its bookings stay in the journal.
   */
  setArchived: protectedProcedure
    .input(setWarehouseArchivedInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.id, WarehouseRole.MANAGER);
      const warehouse = await ctx.db.$transaction(async (tx) => {
        if (input.archived) {
          const remaining = await tx.stock.count({
            where: { warehouseId: input.id, quantity: { not: 0 } },
          });
          if (remaining > 0) {
            throw new TRPCError({
              code: "CONFLICT",
              message: INVENTORY_ERRORS.WAREHOUSE_NOT_EMPTY,
            });
          }
          await tx.user.updateMany({
            where: { activeWarehouseId: input.id },
            data: { activeWarehouseId: null },
          });
        }
        return tx.warehouse.update({
          where: { id: input.id },
          data: { archived: input.archived },
          select: { id: true, name: true, archived: true },
        });
      });
      await audit(ctx.db, {
        action: input.archived ? "WAREHOUSE_ARCHIVED" : "WAREHOUSE_RESTORED",
        actor: actorOf(ctx),
        target: { id: warehouse.id, name: warehouse.name },
        warehouse,
      });
      return warehouse;
    }),

  /**
   * Every active user with their role in the warehouse. Users without a
   * stored role are READER; administrators are MANAGER everywhere.
   */
  members: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    await assertWarehouseRole(ctx, input.id, WarehouseRole.READER);
    const [users, members] = await Promise.all([
      ctx.db.user.findMany({
        where: { active: true },
        select: { ...publicUserSelect, role: true },
        orderBy: { userName: "asc" },
      }),
      ctx.db.warehouseMember.findMany({
        where: { warehouseId: input.id },
        select: { userId: true, role: true },
      }),
    ]);
    const stored = new Map(members.map((row) => [row.userId, row.role]));
    return users.map((user) => ({
      id: user.id,
      userName: user.userName,
      displayName: user.displayName,
      isAdministrator: user.role === Role.ADMINISTRATOR,
      role: stored.get(user.id) ?? WarehouseRole.READER,
    }));
  }),

  /** Managers change roles; READER removes the stored role. */
  setMemberRole: protectedProcedure
    .input(setWarehouseMemberInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.MANAGER);
      const key = {
        userId_warehouseId: {
          userId: input.userId,
          warehouseId: input.warehouseId,
        },
      };
      const previous = await ctx.db.$transaction(async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: input.userId },
          select: { id: true },
        });
        if (!target) throw new TRPCError({ code: "NOT_FOUND" });
        const current = await tx.warehouseMember.findUnique({
          where: key,
          select: { role: true },
        });
        const from = current?.role ?? WarehouseRole.READER;
        if (
          from === WarehouseRole.MANAGER &&
          input.role !== WarehouseRole.MANAGER
        ) {
          const managers = await tx.warehouseMember.count({
            where: {
              warehouseId: input.warehouseId,
              role: WarehouseRole.MANAGER,
              user: { active: true },
            },
          });
          if (managers <= 1) {
            throw new TRPCError({
              code: "CONFLICT",
              message: INVENTORY_ERRORS.LAST_MANAGER,
            });
          }
        }
        if (input.role === WarehouseRole.READER) {
          await tx.warehouseMember.deleteMany({
            where: { userId: input.userId, warehouseId: input.warehouseId },
          });
        } else {
          await tx.warehouseMember.upsert({
            where: key,
            create: {
              userId: input.userId,
              warehouseId: input.warehouseId,
              role: input.role,
            },
            update: { role: input.role },
          });
        }
        return from;
      });
      if (previous !== input.role) {
        await audit(ctx.db, {
          action: "MEMBER_ROLE_CHANGED",
          actor: actorOf(ctx),
          target: { userId: input.userId },
          warehouse: { id: input.warehouseId },
          details: { from: previous, to: input.role },
        });
      }
      return { userId: input.userId, role: input.role };
    }),
});
