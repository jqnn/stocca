import { TRPCError } from "@trpc/server";
import { adminProcedure, createTRPCRouter } from "~/server/api/trpc";
import { actorOf, audit } from "~/server/audit";
import {
  applyMigrations,
  checkSchemaDrift,
  DatabaseBusyError,
  inspectDatabase,
  isDatabaseBusy,
  PrismaCliMissingError,
  withDatabaseLock,
} from "~/server/database/migrations";

/** Turns the lock and CLI errors into tRPC errors the client can show. */
async function guarded<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await withDatabaseLock(task);
  } catch (error) {
    if (error instanceof DatabaseBusyError) {
      throw new TRPCError({ code: "CONFLICT", message: error.message });
    }
    if (error instanceof PrismaCliMissingError) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: error.message,
      });
    }
    throw error;
  }
}

/** Schema state and migrations, for the database section of the settings. */
export const databaseRouter = createTRPCRouter({
  /** Migration history compared with the shipped migrations. Quick, no CLI. */
  status: adminProcedure.query(async () => ({
    inspection: await inspectDatabase(),
    busy: isDatabaseBusy(),
  })),

  /**
   * Full integrity check: the migration history plus a comparison of the
   * actual tables with the schema (`prisma migrate diff`). Read-only.
   */
  check: adminProcedure.mutation(() =>
    guarded(async () => {
      const inspection = await inspectDatabase();
      const drift =
        inspection.state === "managed"
          ? await checkSchemaDrift()
          : ({ state: "error", output: "" } as const);
      return { inspection, drift, checkedAt: new Date() };
    }),
  ),

  /** Applies all pending migrations (`prisma migrate deploy`). */
  migrate: adminProcedure.mutation(({ ctx }) =>
    guarded(async () => {
      const run = await applyMigrations();
      if (run.applied.length > 0) {
        await audit(ctx.db, {
          action: "DATABASE_MIGRATED",
          actor: actorOf(ctx),
          details: { migrations: run.applied },
        });
      }
      return run;
    }),
  ),
});
