import type { Prisma } from "@prisma/client";
import { adminProcedure, createTRPCRouter } from "~/server/api/trpc";
import { auditLogInput } from "~/lib/validators";
import { AUDIT_CATEGORIES } from "~/lib/audit";
import { getLastDirectorySync } from "~/server/settings";

const DAY_MS = 24 * 60 * 60 * 1000;
/** "New users" counts users created within this many days. */
export const NEW_USER_DAYS = 30;

/** Sums `groupBy` counts per key. */
function tally<T extends { _count: { _all: number } }>(
  rows: T[],
  key: (row: T) => string,
): Record<string, number | undefined> {
  const result: Record<string, number | undefined> = {};
  for (const row of rows) {
    result[key(row)] = (result[key(row)] ?? 0) + row._count._all;
  }
  return result;
}

export const adminRouter = createTRPCRouter({
  /**
   * What failed in the background and still needs someone: the sidebar marks
   * it until it is fixed, as a toast is long gone by then.
   */
  attention: adminProcedure.query(async ({ ctx }) => {
    const lastSync = await getLastDirectorySync(ctx.db);
    const failed = (lastSync?.methods ?? [])
      .filter((method) => method.error)
      .map((method) => method.authMethodId);
    const [directories, webhooks] = await Promise.all([
      // the directory may have been deleted since
      failed.length > 0
        ? ctx.db.authMethod.count({ where: { id: { in: failed } } })
        : 0,
      ctx.db.webhook.count({
        where: { active: true, lastError: { not: null } },
      }),
    ]);
    return { directories, webhooks };
  }),

  /** Instance-wide figures for the dashboard's KPI tiles. */
  stats: adminProcedure.query(async ({ ctx }) => {
    const now = Date.now();
    const since24h = new Date(now - DAY_MS);
    const sinceWeek = new Date(now - 7 * DAY_MS);

    const [
      usersByRole,
      newUsers,
      authMethods,
      warehousesByState,
      logins24h,
      failedLogins24h,
      activeUsers,
    ] = await Promise.all([
      ctx.db.user.groupBy({
        by: ["role"],
        where: { active: true },
        _count: { _all: true },
      }),
      ctx.db.user.count({
        where: { createdAt: { gte: new Date(now - NEW_USER_DAYS * DAY_MS) } },
      }),
      ctx.db.authMethod.findMany({
        select: {
          id: true,
          description: true,
          type: true,
          securityType: true,
          _count: { select: { User: true } },
        },
        orderBy: { id: "asc" },
      }),
      ctx.db.warehouse.groupBy({ by: ["archived"], _count: { _all: true } }),
      ctx.db.auditLog.count({
        where: { action: "LOGIN_SUCCEEDED", createdAt: { gte: since24h } },
      }),
      ctx.db.auditLog.count({
        where: { action: "LOGIN_FAILED", createdAt: { gte: since24h } },
      }),
      ctx.db.auditLog.groupBy({
        by: ["actorId"],
        where: {
          action: "LOGIN_SUCCEEDED",
          createdAt: { gte: sinceWeek },
          actorId: { not: null },
        },
      }),
    ]);

    const roles = tally(usersByRole, (row) => row.role);
    const warehouses = tally(warehousesByState, (row) =>
      row.archived ? "archived" : "active",
    );

    return {
      users: {
        total: usersByRole.reduce((sum, row) => sum + row._count._all, 0),
        new: newUsers,
        active: activeUsers.length,
        byRole: {
          ADMINISTRATOR: roles.ADMINISTRATOR ?? 0,
          OPERATOR: roles.OPERATOR ?? 0,
          USER: roles.USER ?? 0,
        },
      },
      authMethods: authMethods.map((method) => ({
        id: method.id,
        description: method.description,
        type: method.type,
        securityType: method.securityType,
        users: method._count.User,
      })),
      warehouses: {
        active: warehouses.active ?? 0,
        archived: warehouses.archived ?? 0,
      },
      logins: { succeeded: logins24h, failed: failedLogins24h },
    };
  }),

  /** Audit log, newest first, paged by id. */
  auditLog: adminProcedure
    .input(auditLogInput)
    .query(async ({ ctx, input }) => {
      const where: Prisma.AuditLogWhereInput = {};
      if (input.category) {
        where.action = { in: [...AUDIT_CATEGORIES[input.category]] };
      }
      if (input.search) {
        where.OR = [
          { actorName: { contains: input.search } },
          { targetName: { contains: input.search } },
          { warehouseName: { contains: input.search } },
        ];
      }

      const entries = await ctx.db.auditLog.findMany({
        where,
        take: input.limit + 1,
        cursor: input.cursor ? { id: input.cursor } : undefined,
        skip: input.cursor ? 1 : 0,
        orderBy: { id: "desc" },
        select: {
          id: true,
          createdAt: true,
          action: true,
          actorId: true,
          actorName: true,
          targetId: true,
          targetName: true,
          warehouseId: true,
          warehouseName: true,
          details: true,
        },
      });

      let nextCursor: number | null = null;
      if (entries.length > input.limit) {
        nextCursor = entries.pop()?.id ?? null;
      }
      return { entries, nextCursor };
    }),
});
