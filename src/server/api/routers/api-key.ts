import { Role } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import {
  createTRPCRouter,
  protectedProcedure,
  publicUserSelect,
} from "~/server/api/trpc";
import { apiKeyListInput, createApiKeyInput, idInput } from "~/lib/validators";
import { actorOf, audit } from "~/server/audit";
import { generateApiKey } from "~/server/api-keys";
import { isDemoMode } from "~/server/demo/config";
import { demoRestrictedError } from "~/server/demo/guard";
import { getSettings } from "~/server/settings";

const DAY_MS = 24 * 60 * 60 * 1000;

const keySelect = {
  id: true,
  name: true,
  prefix: true,
  readOnly: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
  user: { select: publicUserSelect },
} as const;

/**
 * Personal API keys of the REST API. Everybody manages their own keys, which
 * act with their rights; administrators see and revoke every key.
 */
export const apiKeyRouter = createTRPCRouter({
  list: protectedProcedure
    .input(apiKeyListInput)
    .query(async ({ ctx, input }) => {
      const isAdmin = ctx.user.role === Role.ADMINISTRATOR;
      const [keys, settings] = await Promise.all([
        ctx.db.apiKey.findMany({
          where: input.all && isAdmin ? {} : { userId: ctx.user.id },
          orderBy: [{ revokedAt: "asc" }, { createdAt: "desc" }],
          select: keySelect,
        }),
        getSettings(ctx.db),
      ]);
      return {
        keys,
        enabled: settings.apiEnabled,
        rateLimit: settings.apiRateLimitPerMinute,
        isAdmin,
        demo: isDemoMode(),
      };
    }),

  /** Creates a key for the caller; the key itself is only returned here. */
  create: protectedProcedure
    .input(createApiKeyInput)
    .mutation(async ({ ctx, input }) => {
      if (isDemoMode()) throw demoRestrictedError();
      const { key, prefix, hash } = generateApiKey();
      const created = await ctx.db.apiKey.create({
        data: {
          name: input.name,
          prefix,
          hash,
          readOnly: input.readOnly,
          userId: ctx.user.id,
          expiresAt:
            input.expiresInDays > 0
              ? new Date(Date.now() + input.expiresInDays * DAY_MS)
              : null,
        },
        select: keySelect,
      });
      await audit(ctx.db, {
        action: "API_KEY_CREATED",
        actor: actorOf(ctx),
        target: { id: created.id, name: created.name },
        details: {
          prefix,
          readOnly: input.readOnly,
          expiresAt: created.expiresAt?.toISOString() ?? null,
        },
      });
      return { ...created, key };
    }),

  revoke: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const key = await ctx.db.apiKey.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        name: true,
        prefix: true,
        userId: true,
        revokedAt: true,
      },
    });
    if (!key) throw new TRPCError({ code: "NOT_FOUND" });
    if (key.userId !== ctx.user.id && ctx.user.role !== Role.ADMINISTRATOR) {
      throw new TRPCError({ code: "FORBIDDEN" });
    }
    if (key.revokedAt) return { ok: true };

    await ctx.db.apiKey.update({
      where: { id: key.id },
      data: { revokedAt: new Date() },
    });
    await audit(ctx.db, {
      action: "API_KEY_REVOKED",
      actor: actorOf(ctx),
      target: { id: key.id, name: key.name },
      details: { prefix: key.prefix, ownerId: key.userId },
    });
    return { ok: true };
  }),
});
