/**
 * YOU PROBABLY DON'T NEED TO EDIT THIS FILE, UNLESS:
 * 1. You want to modify request context (see Part 1).
 * 2. You want to create a new middleware or type of procedure (see Part 3).
 *
 * TL;DR - This is where all the tRPC server stuff is created and plugged in. The pieces you will
 * need to use are documented accordingly near the end.
 */

import { Role, WarehouseRole } from "@prisma/client";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";

import { auth, type Session } from "~/server/auth";
import { getClientIpFromHeaders } from "~/server/auth/rate-limit";
import { db } from "~/server/db";
import { serverErrorId } from "~/server/api/error-id";
import { RATE_LIMITED_MESSAGE } from "~/lib/rate-limit";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import {
  consumeRateLimit,
  ipClient,
  type RateLimitResult,
} from "~/server/rate-limit";

/**
 * 1. CONTEXT
 *
 * This section defines the "contexts" that are available in the backend API.
 *
 * These allow you to access things when processing a request, like the database, the session, etc.
 *
 * This helper generates the "internals" for a tRPC context. The API handler and RSC clients each
 * wrap this and provides the required context.
 *
 * @see https://trpc.io/docs/server/context
 */
export const createTRPCContext = async (opts: {
  headers: Headers;
}): Promise<{
  db: typeof db;
  session: Session | null;
  headers: Headers;
  /**
   * Website rate limit of this request; procedures fail with
   * TOO_MANY_REQUESTS when it is exceeded. Unset for contexts built by hand
   * (tests), which are not limited.
   */
  rateLimit?: RateLimitResult;
}> => {
  const session = await auth();

  // Counted once per HTTP request (a batch of procedures) or page render.
  const rateLimit = await consumeRateLimit(
    db,
    "web",
    session
      ? `user:${session.user.id}`
      : ipClient(getClientIpFromHeaders(opts.headers)),
  );

  return {
    db,
    session,
    rateLimit,
    ...opts,
  };
};

export type TRPCContext = Awaited<ReturnType<typeof createTRPCContext>>;

/**
 * 2. INITIALIZATION
 *
 * This is where the tRPC API is initialized, connecting the context and transformer. We also parse
 * ZodErrors so that you get typesafety on the frontend if your procedure fails due to validation
 * errors on the backend.
 */
const t = initTRPC.context<typeof createTRPCContext>().create({
  // only add the artificial dev delay in `next dev`, not in tests
  isDev: process.env.NODE_ENV === "development",
  transformer: superjson,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        zodError:
          error.cause instanceof ZodError ? error.cause.flatten() : null,
        // shown to the user, logged by the route handler
        errorId: serverErrorId(error),
      },
    };
  },
});

/**
 * Create a server-side caller.
 *
 * @see https://trpc.io/docs/server/server-side-calls
 */
export const createCallerFactory = t.createCallerFactory;

/**
 * 3. ROUTER & PROCEDURE (THE IMPORTANT BIT)
 *
 * These are the pieces you use to build your tRPC API. You should import these a lot in the
 * "/src/server/api/routers" directory.
 */

/**
 * This is how you create new routers and sub-routers in your tRPC API.
 *
 * @see https://trpc.io/docs/router
 */
export const createTRPCRouter = t.router;

/**
 * Middleware for timing procedure execution and adding an artificial delay in development.
 *
 * You can remove this if you don't like it, but it can help catch unwanted waterfalls by simulating
 * network latency that would occur in production but not in local development.
 */
const timingMiddleware = t.middleware(async ({ next, path }) => {
  const start = Date.now();

  if (t._config.isDev) {
    // artificial delay in dev
    const waitMs = Math.floor(Math.random() * 400) + 100;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  const result = await next();

  const end = Date.now();
  console.log(`[TRPC] ${path} took ${end - start}ms to execute`);

  return result;
});

/** Rejects requests above the website rate limit (see `createTRPCContext`). */
const rateLimitMiddleware = t.middleware(({ ctx, next }) => {
  if (ctx.rateLimit && !ctx.rateLimit.allowed) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: RATE_LIMITED_MESSAGE,
    });
  }
  return next();
});

/**
 * Public (unauthenticated) procedure
 *
 * This is the base piece you use to build new queries and mutations on your tRPC API. It does not
 * guarantee that a user querying is authorized, but you can still access user session data if they
 * are logged in.
 */
export const publicProcedure = t.procedure
  .use(rateLimitMiddleware)
  .use(timingMiddleware);

/**
 * Protected (authenticated) procedure
 *
 * If you want a query or mutation to ONLY be accessible to logged in users, use this. It verifies
 * the session is valid, re-loads the user from the database (so a demoted or deactivated user
 * loses access immediately) and exposes `ctx.user = { id, role }`.
 *
 * @see https://trpc.io/docs/procedures
 */
export const protectedProcedure = t.procedure
  .use(rateLimitMiddleware)
  .use(timingMiddleware)
  .use(async ({ ctx, next }) => {
    if (!ctx.session?.user) {
      throw new TRPCError({ code: "UNAUTHORIZED" });
    }

    const userId = Number(ctx.session.user.id);
    if (!Number.isInteger(userId)) {
      throw new TRPCError({ code: "UNAUTHORIZED" });
    }

    const user = await ctx.db.user.findUnique({
      where: { id: userId, active: true },
      select: { id: true, role: true },
    });
    if (!user) {
      throw new TRPCError({ code: "UNAUTHORIZED" });
    }

    return next({
      ctx: {
        // infers the `session` as non-nullable
        session: { ...ctx.session, user: ctx.session.user },
        user,
      },
    });
  });

/**
 * Admin procedure
 *
 * Only accessible to users with the global role ADMINISTRATOR.
 */
export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== Role.ADMINISTRATOR) {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next();
});

/**
 * Operator procedure
 *
 * Users with the global role OPERATOR or ADMINISTRATOR, who maintain the
 * article catalog and the categories.
 */
export const operatorProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role === Role.USER) {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next();
});

/**
 * 4. AUTHORIZATION HELPERS
 *
 * Warehouse-scoped authorization. Every user is at least READER in every
 * warehouse; `WarehouseMember` rows only hold promotions to STAFF or MANAGER.
 * Global administrators are MANAGER everywhere, so no warehouse can end up
 * without anyone able to manage it.
 */

type AuthzCtx = {
  db: typeof db;
  user: { id: number; role: Role };
};

export { hasWarehouseRole };

/** The role stored for `userId` in the warehouse, or READER without a row. */
export async function getMemberRole(
  database: typeof db,
  userId: number,
  warehouseId: number,
): Promise<WarehouseRole> {
  const member = await database.warehouseMember.findUnique({
    where: { userId_warehouseId: { userId, warehouseId } },
    select: { role: true },
  });
  return member?.role ?? WarehouseRole.READER;
}

/**
 * The caller's effective role in the warehouse: MANAGER for administrators,
 * else the stored role or READER. Throws NOT_FOUND if the warehouse does not
 * exist.
 */
export async function getWarehouseRole(
  ctx: AuthzCtx,
  warehouseId: number,
): Promise<WarehouseRole> {
  const warehouse = await ctx.db.warehouse.findUnique({
    where: { id: warehouseId },
    select: { id: true },
  });
  if (!warehouse) throw new TRPCError({ code: "NOT_FOUND" });
  if (ctx.user.role === Role.ADMINISTRATOR) return WarehouseRole.MANAGER;
  return getMemberRole(ctx.db, ctx.user.id, warehouseId);
}

/**
 * The caller's effective role in every warehouse at once, for lists. Use
 * `roleIn(roles, warehouseId)` to read it.
 */
export async function getWarehouseRoles(
  ctx: AuthzCtx,
): Promise<Map<number, WarehouseRole> | "ALL_MANAGER"> {
  if (ctx.user.role === Role.ADMINISTRATOR) return "ALL_MANAGER";
  const rows = await ctx.db.warehouseMember.findMany({
    where: { userId: ctx.user.id },
    select: { warehouseId: true, role: true },
  });
  return new Map(rows.map((row) => [row.warehouseId, row.role]));
}

export function roleIn(
  roles: Map<number, WarehouseRole> | "ALL_MANAGER",
  warehouseId: number,
): WarehouseRole {
  if (roles === "ALL_MANAGER") return WarehouseRole.MANAGER;
  return roles.get(warehouseId) ?? WarehouseRole.READER;
}

/**
 * Throws FORBIDDEN unless the caller has at least `minRole` in the
 * warehouse. Returns the caller's effective role.
 */
export async function assertWarehouseRole(
  ctx: AuthzCtx,
  warehouseId: number,
  minRole: WarehouseRole,
) {
  const role = await getWarehouseRole(ctx, warehouseId);
  if (!hasWarehouseRole(role, minRole)) {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return role;
}

/**
 * Fields of a user that are safe to expose to other users.
 */
export const publicUserSelect = {
  id: true,
  userName: true,
  displayName: true,
} as const;
