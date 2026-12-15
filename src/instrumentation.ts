/**
 * Runs once when the Next.js server starts.
 * @see https://nextjs.org/docs/app/guides/instrumentation
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // The schema is never migrated automatically: the setup page creates it on
  // the first start, the admin settings apply later migrations.
  const { logDatabaseState } = await import("~/server/database/startup");
  await logDatabaseState();

  if (process.env.DEMO === "true") {
    // resets the demo data now and then periodically; no directory sync,
    // retention or low-stock emails
    const { startDemo } = await import("~/server/demo/scheduler");
    await startDemo();
    return;
  }

  const [{ startMaintenanceScheduler }, { db }] = await Promise.all([
    import("~/server/maintenance"),
    import("~/server/db"),
  ]);
  startMaintenanceScheduler(db);
}
