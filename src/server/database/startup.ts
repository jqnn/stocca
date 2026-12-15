import "server-only";

import { inspectDatabase } from "~/server/database/migrations";

/** Tells the operator in the server log what the database still needs. */
export async function logDatabaseState() {
  const inspection = await inspectDatabase();
  switch (inspection.state) {
    case "unreachable":
      console.warn(
        `[database] The database cannot be reached${inspection.code ? ` (${inspection.code})` : ""}. Check DATABASE_URL.`,
      );
      return;
    case "empty":
      console.log(
        "[database] The database is empty. Open /setup in the browser to set up stocca.",
      );
      return;
    case "foreign":
      console.error(
        "[database] The database has tables but no stocca migration history. Use an empty database.",
      );
      return;
    case "managed": {
      const count = (state: string) =>
        inspection.migrations.filter((migration) => migration.state === state)
          .length;
      const pending = count("pending");
      const failed = count("failed");
      if (failed > 0) {
        console.error(
          `[database] ${failed} migration(s) failed earlier and need manual repair (prisma migrate resolve).`,
        );
      }
      if (pending > 0) {
        console.warn(
          `[database] ${pending} migration(s) pending. Apply them in the admin settings (Settings → Database).`,
        );
      } else if (failed === 0) {
        console.log("[database] Schema is up to date.");
      }
      return;
    }
  }
}
