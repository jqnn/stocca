import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  adminProcedure,
  createTRPCRouter,
  protectedProcedure,
} from "~/server/api/trpc";
import {
  DEMO_LOCKED_SETTING_KEYS,
  RECIPIENT_RETENTION_MAX_DAYS,
  RECIPIENT_RETENTION_MIN_DAYS,
  settingsSchema,
} from "~/lib/settings";
import { id } from "~/lib/validators";
import { actorOf, audit } from "~/server/audit";
import {
  getLastAuditPrune,
  getLastDirectorySync,
  getLastRecipientCleanup,
  getSettings,
  updateSettings,
} from "~/server/settings";
import {
  getDirectorySyncProgress,
  isDirectorySyncRunning,
  runDirectorySync,
} from "~/server/directory-sync";
import { pruneAuditLog } from "~/server/maintenance";
import {
  anonymizeRecipients,
  countExpiredRecipients,
} from "~/server/recipient-retention";
import { invalidateRateLimits } from "~/server/rate-limit";
import { isDemoMode } from "~/server/demo/config";
import { demoRestrictedError } from "~/server/demo/guard";

export const settingsRouter = createTRPCRouter({
  get: adminProcedure.query(({ ctx }) => getSettings(ctx.db)),

  /** The settings that change what every user sees. */
  shared: protectedProcedure.query(async ({ ctx }) => {
    const { ticketUrlTemplate } = await getSettings(ctx.db);
    return { ticketUrlTemplate };
  }),

  update: adminProcedure
    .input(settingsSchema)
    .mutation(async ({ ctx, input }) => {
      if (isDemoMode()) {
        const current = await getSettings(ctx.db);
        if (
          DEMO_LOCKED_SETTING_KEYS.some((key) => current[key] !== input[key])
        ) {
          throw demoRestrictedError();
        }
      }

      const { settings, changed } = await updateSettings(ctx.db, input);
      if (changed.length > 0) {
        invalidateRateLimits();
        await audit(ctx.db, {
          action: "SETTINGS_UPDATED",
          actor: actorOf(ctx),
          details: { changes: changed },
        });
      }
      return settings;
    }),

  /** State of the directory sync and the cleanup jobs. */
  status: adminProcedure.query(async ({ ctx }) => {
    const [
      lastSync,
      lastPrune,
      lastRecipientCleanup,
      directories,
      oldestAudit,
    ] = await Promise.all([
      getLastDirectorySync(ctx.db),
      getLastAuditPrune(ctx.db),
      getLastRecipientCleanup(ctx.db),
      ctx.db.authMethod.count({ where: { type: { in: ["LDAP", "AD"] } } }),
      ctx.db.auditLog.findFirst({
        orderBy: { id: "asc" },
        select: { createdAt: true },
      }),
    ]);
    return {
      directories,
      syncRunning: isDirectorySyncRunning(),
      syncProgress: getDirectorySyncProgress(),
      lastSync,
      lastPrune,
      lastRecipientCleanup,
      oldestAuditEntry: oldestAudit?.createdAt ?? null,
    };
  }),

  /** Syncs every directory, or only `authMethodId` to retry a failed one. */
  syncDirectories: adminProcedure
    .input(z.object({ authMethodId: id }).optional())
    .mutation(async ({ ctx, input }) => {
      const result = await runDirectorySync(ctx.db, {
        trigger: "manual",
        actor: actorOf(ctx),
        authMethodId: input?.authMethodId,
      });
      if (!result) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "A directory sync is already running.",
        });
      }
      return result;
    }),

  /** Applies the audit log retention now instead of waiting for the schedule. */
  pruneAuditLog: adminProcedure.mutation(async ({ ctx }) => {
    const settings = await getSettings(ctx.db);
    return {
      deleted: await pruneAuditLog(ctx.db, settings.auditRetentionDays),
    };
  }),

  /** What a retention of `days` would remove now, to see it before saving. */
  expiredRecipients: adminProcedure
    .input(
      z.object({
        days: z
          .number()
          .int()
          .min(RECIPIENT_RETENTION_MIN_DAYS)
          .max(RECIPIENT_RETENTION_MAX_DAYS),
      }),
    )
    .query(({ ctx, input }) => countExpiredRecipients(ctx.db, input)),

  /** Applies the recipient retention now instead of waiting for the job. */
  anonymizeRecipients: adminProcedure.mutation(async ({ ctx }) => {
    const { recipientRetentionDays } = await getSettings(ctx.db);
    return anonymizeRecipients(ctx.db, {
      days: recipientRetentionDays,
      actor: actorOf(ctx),
    });
  }),
});
