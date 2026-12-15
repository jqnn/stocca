/**
 * First start: the server applies the migrations on start (see
 * `~/server/database/startup`), then the setup page (`/setup`) creates the
 * first administrator. Demo instances load the demo data on start instead
 * and never need the setup page.
 *
 * Setup counts as done as soon as the database has a migration history and
 * at least one user. From then on `/setup` is closed for good.
 */
import "server-only";

import { db } from "~/server/db";
import { hashPassword } from "~/server/auth/password";
import { audit } from "~/server/audit";
import { createUserRecord } from "~/server/users";
import { isDemoMode } from "~/server/demo/config";
import { resetDemoData } from "~/server/demo/scheduler";
import {
  applyMigrations,
  inspectDatabase,
  type DatabaseInspection,
  withDatabaseLock,
} from "~/server/database/migrations";
import type { SetupAdminInput } from "~/lib/validators";

/** Description of the local auth method, as the demo data names it too. */
const LOCAL_AUTH_METHOD = "local";

export type SetupStep =
  | { step: "unreachable"; code: string | null }
  /** The database has tables that stocca did not create. */
  | { step: "foreign" }
  /**
   * The schema is missing or incomplete: the migrations on start did not run
   * or failed.
   */
  | {
      step: "database";
      /** Migrations that failed and need manual repair. */
      failed: string[];
    }
  /** Schema is ready; the first administrator is missing. */
  | { step: "admin" }
  /** Demo instance: schema is ready; the demo data is missing. */
  | { step: "demo" }
  | { step: "done" };

const globalForSetup = globalThis as unknown as {
  stoccaSetupDone: boolean | undefined;
};

/** A count of 0 also when the table does not exist yet. */
async function countUsers() {
  try {
    return await db.user.count();
  } catch {
    return 0;
  }
}

/** The step derived from the database state; pure for tests. */
export function setupStepOf(
  inspection: DatabaseInspection,
  users: number,
  demo: boolean,
): SetupStep {
  switch (inspection.state) {
    case "unreachable":
      return { step: "unreachable", code: inspection.code };
    case "foreign":
      return { step: "foreign" };
    case "empty":
      return { step: "database", failed: [] };
    case "managed": {
      // an instance in use: pending migrations belong to the admin settings
      if (users > 0) return { step: "done" };
      const failed = inspection.migrations
        .filter((migration) => migration.state === "failed")
        .map((migration) => migration.name);
      const pending = inspection.migrations.some(
        (migration) => migration.state === "pending",
      );
      if (pending || failed.length > 0) return { step: "database", failed };
      return { step: demo ? "demo" : "admin" };
    }
  }
}

/** Where the first start stands. Once done, it is not checked again. */
export async function getSetupStep(): Promise<SetupStep> {
  if (globalForSetup.stoccaSetupDone) return { step: "done" };

  const inspection = await inspectDatabase();
  const users = inspection.state === "managed" ? await countUsers() : 0;
  const step = setupStepOf(inspection, users, isDemoMode());
  if (step.step === "done") globalForSetup.stoccaSetupDone = true;
  return step;
}

export async function isSetupComplete() {
  return (await getSetupStep()).step === "done";
}

export class SetupClosedError extends Error {
  constructor() {
    super("The setup is not available in this state.");
    this.name = "SetupClosedError";
  }
}

export type SetupRetryResult = {
  ok: boolean;
  /** Output of `prisma migrate deploy`, shown when it failed. */
  output: string;
  step: SetupStep;
};

/**
 * Repeats what the server start does when it did not get through, e.g.
 * because the database came up later: applies pending migrations and, on
 * demo instances, loads the demo data. Only while no user exists.
 */
export async function retrySetup(): Promise<SetupRetryResult> {
  return withDatabaseLock(async () => {
    let step = await getSetupStep();
    if (step.step === "done") throw new SetupClosedError();

    let output = "";
    // failed migrations need manual repair; `migrate deploy` would refuse
    if (step.step === "database" && step.failed.length === 0) {
      const run = await applyMigrations();
      output = run.output;
      step = await getSetupStep();
      if (!run.ok) return { ok: false, output, step };
    }
    if (step.step === "demo") {
      await resetDemoData();
      step = await getSetupStep();
    }
    return { ok: true, output, step };
  });
}

/**
 * Creates the first administrator, a local account, plus the local auth
 * method. Refuses once any user exists, so it cannot be used to take over
 * an instance that is already set up.
 */
export async function createInitialAdmin(input: SetupAdminInput) {
  return withDatabaseLock(async () => {
    const current = await getSetupStep();
    if (current.step !== "admin") throw new SetupClosedError();

    const password = await hashPassword(input.password);
    const user = await db.$transaction(async (tx) => {
      // checked again inside the transaction; the lock covers this process
      if ((await tx.user.count()) > 0) throw new SetupClosedError();

      const local =
        (await tx.authMethod.findFirst({
          where: { type: "LOCAL", description: LOCAL_AUTH_METHOD },
          select: { id: true },
        })) ??
        (await tx.authMethod.create({
          data: { type: "LOCAL", description: LOCAL_AUTH_METHOD },
          select: { id: true },
        }));

      return createUserRecord(tx, {
        userName: input.userName,
        displayName: input.displayName || null,
        email: input.email,
        role: "ADMINISTRATOR",
        authMethodId: local.id,
        password,
      });
    });

    globalForSetup.stoccaSetupDone = true;
    await audit(db, {
      action: "SETUP_COMPLETED",
      actor: { id: user.id, name: user.userName },
      target: { id: user.id, name: user.userName },
    });
    console.log(`[setup] Created the administrator "${user.userName}".`);
    return { userName: user.userName };
  });
}
