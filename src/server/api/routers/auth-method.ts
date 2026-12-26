import { TRPCError } from "@trpc/server";
import { createTRPCRouter, adminProcedure } from "~/server/api/trpc";
import {
  authMethodExistsInput,
  createAuthMethodInput,
  idInput,
  isOtherDirectoryServer,
  updateAuthMethodInput,
} from "~/lib/validators";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { withConflict } from "~/server/api/prisma-errors";
import { actorOf, audit } from "~/server/audit";
import { testDirectory } from "~/server/auth/directory";
import { assertAuthMethodAllowedInDemo } from "~/server/demo/guard";

const DESCRIPTION_TAKEN =
  "An authentication method with this description already exists.";

/** Fields of a directory method that can be edited, besides the password. */
const EDITABLE_FIELDS = [
  "description",
  "controllers",
  "baseDN",
  "usersDN",
  "uidAttribute",
  "accountSuffix",
  "securityType",
  "port",
  "userName",
] as const;

export const authMethodRouter = createTRPCRouter({
  findAll: adminProcedure.query(async ({ ctx }) => {
    return ctx.db.authMethod.findMany({
      omit: { password: true },
      include: { _count: { select: { User: true } } },
    });
  }),

  countUsers: adminProcedure.input(idInput).query(async ({ ctx, input }) => {
    return ctx.db.user.count({
      where: { authMethodId: input.id },
    });
  }),

  exists: adminProcedure
    .input(authMethodExistsInput)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.authMethod
        .findFirst({ where: { description: input.description } })
        .then((authMethod) => {
          return authMethod != null;
        });
    }),

  create: adminProcedure
    .input(createAuthMethodInput)
    .mutation(async ({ ctx, input }) => {
      assertAuthMethodAllowedInDemo(input.type);
      const authMethod = await withConflict(
        () =>
          ctx.db.authMethod.create({
            data: {
              description: input.description,
              type: input.type,
              controllers: input.controllers,
              baseDN: input.baseDN,
              usersDN: input.usersDN,
              uidAttribute: input.uidAttribute,
              accountSuffix: input.accountSuffix,
              securityType: input.securityType,
              port: input.port,
              userName: input.userName,
              password: input.password,
            },
          }),
        DESCRIPTION_TAKEN,
      );
      await audit(ctx.db, {
        action: "AUTH_METHOD_CREATED",
        actor: actorOf(ctx),
        target: { id: authMethod.id, name: authMethod.description },
        details: { type: authMethod.type },
      });
      return authMethod;
    }),

  /**
   * Changes an LDAP/AD method. An empty password keeps the stored one; for
   * another server it has to be entered again, so that nobody can have it
   * sent to a machine of their own.
   */
  update: adminProcedure
    .input(updateAuthMethodInput)
    .mutation(async ({ ctx, input }) => {
      const { id, type, password, ...fields } = input;
      const before = await ctx.db.authMethod.findUnique({
        where: { id },
        omit: { password: false },
      });
      if (!before) throw new TRPCError({ code: "NOT_FOUND" });
      if (before.type === "LOCAL" || before.type !== type) {
        throw new TRPCError({ code: "BAD_REQUEST" });
      }
      assertAuthMethodAllowedInDemo(type);

      const changed: string[] = EDITABLE_FIELDS.filter(
        (field) => (before[field] ?? "") !== fields[field],
      );
      if (
        password === "" &&
        (isOtherDirectoryServer(before, fields) || !before.password)
      ) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: INVENTORY_ERRORS.BIND_PASSWORD_REQUIRED,
        });
      }
      if (password !== "" && password !== before.password) {
        changed.push("password");
      }

      const authMethod = await withConflict(
        () =>
          ctx.db.authMethod.update({
            where: { id },
            data: { ...fields, ...(password !== "" && { password }) },
            omit: { password: true },
          }),
        DESCRIPTION_TAKEN,
      );
      if (changed.length > 0) {
        await audit(ctx.db, {
          action: "AUTH_METHOD_UPDATED",
          actor: actorOf(ctx),
          target: { id, name: authMethod.description },
          details: { fields: changed },
        });
      }
      return authMethod;
    }),

  /** Tries the stored service account on every controller of a method. */
  test: adminProcedure.input(idInput).query(async ({ ctx, input }) => {
    const authMethod = await ctx.db.authMethod.findUnique({
      where: { id: input.id },
      omit: { password: false },
    });
    if (!authMethod) throw new TRPCError({ code: "NOT_FOUND" });
    if (authMethod.type === "LOCAL") {
      throw new TRPCError({ code: "BAD_REQUEST" });
    }
    assertAuthMethodAllowedInDemo(authMethod.type);
    return testDirectory(authMethod);
  }),

  delete: adminProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const target = await ctx.db.authMethod.findUnique({
      where: { id: input.id },
      select: { description: true, type: true },
    });
    const result = await ctx.db.authMethod.deleteMany({
      where: { id: input.id },
    });
    if (result.count > 0) {
      await audit(ctx.db, {
        action: "AUTH_METHOD_DELETED",
        actor: actorOf(ctx),
        target: { id: input.id, name: target?.description ?? null },
        details: target ? { type: target.type } : undefined,
      });
    }
    return result;
  }),
});
