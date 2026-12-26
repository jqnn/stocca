import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import {
  changePasswordInput,
  setActiveWarehouseInput,
  setLowStockDigestInput,
} from "~/lib/validators";
import { actorOf, audit } from "~/server/audit";
import { verifyPassword } from "~/server/auth/password";
import {
  isLoginRateLimited,
  recordFailedLogin,
  resetFailedLogins,
} from "~/server/auth/rate-limit";
import { replacePassword } from "~/server/auth/replace-password";
import { assertNotProtectedDemoUser } from "~/server/demo/guard";

/** The signed-in user's own preferences. */
export const profileRouter = createTRPCRouter({
  get: protectedProcedure.query(async ({ ctx }) => {
    const user = await ctx.db.user.findUniqueOrThrow({
      where: { id: ctx.user.id },
      select: {
        email: true,
        lowStockDigest: true,
        activeWarehouse: { select: { id: true, name: true, archived: true } },
        authMethod: { select: { type: true } },
      },
    });
    const { activeWarehouse, authMethod, ...rest } = user;
    return {
      ...rest,
      /** Whether the password is stocca's own, not that of a directory. */
      localAccount: authMethod.type === "LOCAL",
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

  /** Replaces the own password and signs out everywhere else. */
  changePassword: protectedProcedure
    .input(changePasswordInput)
    .mutation(async ({ ctx, input }) => {
      const { id } = ctx.user;
      await assertNotProtectedDemoUser(ctx.db, id);
      const user = await ctx.db.user.findUniqueOrThrow({
        where: { id },
        select: {
          userName: true,
          password: true,
          authMethod: { select: { type: true } },
        },
      });
      if (user.authMethod.type !== "LOCAL") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Directory users change their password in LDAP/AD.",
        });
      }

      // like at the sign-in: an unattended browser must not help to guess it
      const attempts = `change-password|${id}`;
      if (isLoginRateLimited(attempts)) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: INVENTORY_ERRORS.TOO_MANY_ATTEMPTS,
        });
      }
      const current = user.password
        ? await verifyPassword(user.password, input.currentPassword)
        : null;
      if (!current?.valid) {
        recordFailedLogin(attempts);
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: INVENTORY_ERRORS.WRONG_PASSWORD,
        });
      }
      resetFailedLogins(attempts);

      const { id: session } = ctx.session;
      await replacePassword(ctx.db, {
        userId: id,
        password: input.newPassword,
        keepSession: session ? Number(session) : null,
      });
      await audit(ctx.db, {
        action: "USER_PASSWORD_CHANGED",
        actor: actorOf(ctx),
        target: { id, name: user.userName },
      });
      return { changed: true };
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
