import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { adminProcedure, createTRPCRouter } from "~/server/api/trpc";
import { DEMO_LOCKED_SETTING_KEYS, settingsSchema } from "~/lib/settings";
import { id } from "~/lib/validators";
import { actorOf, audit } from "~/server/audit";
import {
  getLastAuditPrune,
  getLastDirectorySync,
  getSettings,
  updateSettings,
} from "~/server/settings";
import {
  getDirectorySyncProgress,
  isDirectorySyncRunning,
  runDirectorySync,
} from "~/server/directory-sync";
import { pruneAuditLog } from "~/server/maintenance";
import { invalidateRateLimits } from "~/server/rate-limit";
import { isDemoMode } from "~/server/demo/config";
import { demoRestrictedError } from "~/server/demo/guard";

export const settingsRouter = createTRPCRouter({
  get: adminProcedure.query(({ ctx }) => getSettings(ctx.db)),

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

  /** State of the directory sync and the audit log cleanup. */
  status: adminProcedure.query(async ({ ctx }) => {
    const [lastSync, lastPrune, directories, oldestAudit] = await Promise.all([
      getLastDirectorySync(ctx.db),
      getLastAuditPrune(ctx.db),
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
});
