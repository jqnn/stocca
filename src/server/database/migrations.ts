/**
 * State of the database schema and Prisma migrations, used by the setup page
 * (first start) and the database section of the admin settings.
 *
 * The migration history is read straight from `_prisma_migrations` and
 * compared with `prisma/migrations`, which needs no CLI and is quick enough
 * for every page view. Applying migrations and the drift check run the Prisma
 * CLI (`prisma migrate deploy` / `prisma migrate diff`), the same tool a
 * manual migration would use.
 */
import "server-only";

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { db } from "~/server/db";

export type MigrationState =
  /** Applied and unchanged. */
  | "applied"
  /** Shipped with this version but not applied yet. */
  | "pending"
  /** Started but never finished; needs manual repair. */
  | "failed"
  /** Applied, but the shipped file differs from the one that was applied. */
  | "modified"
  /** Applied, but not shipped with this version (e.g. after a downgrade). */
  | "unknown";

export type MigrationInfo = {
  name: string;
  state: MigrationState;
  appliedAt: Date | null;
};

export type DatabaseInspection =
  | {
      state: "unreachable";
      /** Prisma error code such as P1001, if there is one. */
      code: string | null;
    }
  /** No tables at all: a fresh database. */
  | { state: "empty" }
  /** Tables, but no migration history: not created by stocca. */
  | { state: "foreign" }
  | { state: "managed"; migrations: MigrationInfo[] };

/** A shipped migration (`prisma/migrations/<name>/migration.sql`). */
export type LocalMigration = { name: string; script: string };

/** A row of Prisma's `_prisma_migrations` table. */
export type MigrationRow = {
  migration_name: string;
  checksum: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
};

const MIGRATIONS_TABLE = "_prisma_migrations";

function projectPath(...segments: string[]) {
  // the standalone server runs from /app, `next dev` from the repository
  return path.join(process.cwd(), ...segments);
}

const schemaPath = () => projectPath("prisma", "schema.prisma");
const migrationsDir = () => projectPath("prisma", "migrations");

function sha256(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Same comparison as Prisma's schema engine: a checksum also matches when
 * the file only differs in its line endings.
 */
export function scriptMatchesChecksum(script: string, checksum: string) {
  const unix = script.replace(/\r\n/g, "\n");
  const windows = unix.replace(/\n/g, "\r\n");
  const expected = checksum.toLowerCase();
  return [script, windows, unix].some(
    (variant) => sha256(variant) === expected,
  );
}

/** Compares the shipped migrations with the history in the database. */
export function compareMigrations(
  local: LocalMigration[],
  rows: MigrationRow[],
): MigrationInfo[] {
  // rows marked as rolled back (`prisma migrate resolve --rolled-back`) no
  // longer count; the migration is applied again by the next deploy
  const active = rows.filter((row) => row.rolled_back_at === null);
  const byName = new Map<string, MigrationRow[]>();
  for (const row of active) {
    byName.set(row.migration_name, [
      ...(byName.get(row.migration_name) ?? []),
      row,
    ]);
  }

  const result: MigrationInfo[] = [...local]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, script }) => {
      const matches = byName.get(name) ?? [];
      const finished = matches.find((row) => row.finished_at !== null);
      if (finished) {
        return {
          name,
          state: scriptMatchesChecksum(script, finished.checksum)
            ? "applied"
            : "modified",
          appliedAt: finished.finished_at,
        };
      }
      return {
        name,
        state: matches.length > 0 ? "failed" : "pending",
        appliedAt: null,
      };
    });

  const shipped = new Set(local.map((migration) => migration.name));
  const unknown = [...byName.entries()]
    .filter(([name]) => !shipped.has(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, matches]): MigrationInfo => {
      const finished = matches.find((row) => row.finished_at !== null);
      return {
        name,
        state: finished ? "unknown" : "failed",
        appliedAt: finished?.finished_at ?? null,
      };
    });

  return [...result, ...unknown];
}

let localMigrations: Promise<LocalMigration[]> | undefined;

/** The migrations shipped with this version; they never change at runtime. */
export function readLocalMigrations(): Promise<LocalMigration[]> {
  localMigrations ??= (async () => {
    const dir = migrationsDir();
    const entries = await readdir(dir, { withFileTypes: true });
    const migrations: LocalMigration[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const file = path.join(dir, entry.name, "migration.sql");
      if (!existsSync(file)) continue;
      migrations.push({
        name: entry.name,
        script: await readFile(file, "utf8"),
      });
    }
    return migrations.sort((a, b) => a.name.localeCompare(b.name));
  })().catch((error: unknown) => {
    localMigrations = undefined;
    throw error;
  });
  return localMigrations;
}

/**
 * Connection errors whose code Prisma does not always set (`errorCode` is
 * undefined for errors raised by `$queryRaw`), recognised by their message.
 */
const CONNECTION_ERROR_MESSAGES: [RegExp, string][] = [
  [/Authentication failed against database server/i, "P1000"],
  [/Can't reach database server/i, "P1001"],
  [/Database `[^`]*` does not exist/i, "P1003"],
];

export function prismaErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const record = error as {
    errorCode?: unknown;
    code?: unknown;
    message?: unknown;
  };
  for (const value of [record.errorCode, record.code]) {
    if (typeof value === "string" && /^P\d{4}$/.test(value)) return value;
  }
  if (typeof record.message === "string") {
    const message = record.message;
    const match = CONNECTION_ERROR_MESSAGES.find(([pattern]) =>
      pattern.test(message),
    );
    if (match) return match[1];
  }
  return null;
}

/** Looks at the database without changing anything. Never throws. */
export async function inspectDatabase(
  options: {
    /** Skips logging a connection error, e.g. while waiting on start. */
    quiet?: boolean;
  } = {},
): Promise<DatabaseInspection> {
  let tables: string[];
  try {
    const rows = await db.$queryRaw<{ t: string }[]>`
      SELECT TABLE_NAME AS t
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()`;
    tables = rows.map(({ t }) => String(t).toLowerCase());
  } catch (error) {
    if (!options.quiet) {
      console.error("[database] The database cannot be reached:", error);
    }
    return { state: "unreachable", code: prismaErrorCode(error) };
  }

  if (!tables.includes(MIGRATIONS_TABLE)) {
    return { state: tables.length === 0 ? "empty" : "foreign" };
  }

  try {
    const [rows, local] = await Promise.all([
      db.$queryRaw<MigrationRow[]>`
        SELECT migration_name, checksum, finished_at, rolled_back_at
        FROM _prisma_migrations`,
      readLocalMigrations(),
    ]);
    return { state: "managed", migrations: compareMigrations(local, rows) };
  } catch (error) {
    console.error("[database] Reading the migration history failed:", error);
    return { state: "unreachable", code: prismaErrorCode(error) };
  }
}

/** How long {@link inspectDatabaseCached} reuses a result. */
const INSPECTION_TTL_MS = 60_000;

const globalForInspection = globalThis as unknown as {
  stoccaInspection:
    | { at: number; value: Promise<DatabaseInspection> }
    | undefined;
};

/**
 * {@link inspectDatabase}, reused for a minute. For the hint in the admin
 * navigation, which is rendered on every page view.
 */
export function inspectDatabaseCached(): Promise<DatabaseInspection> {
  const cached = globalForInspection.stoccaInspection;
  if (cached && Date.now() - cached.at < INSPECTION_TTL_MS) {
    return cached.value;
  }
  const value = inspectDatabase();
  globalForInspection.stoccaInspection = { at: Date.now(), value };
  return value;
}

function rememberInspection(inspection: DatabaseInspection) {
  globalForInspection.stoccaInspection = {
    at: Date.now(),
    value: Promise.resolve(inspection),
  };
}

/** Names of the migrations `prisma migrate deploy` would apply. */
export function pendingMigrations(inspection: DatabaseInspection): string[] {
  if (inspection.state !== "managed") return [];
  return inspection.migrations
    .filter((migration) => migration.state === "pending")
    .map((migration) => migration.name);
}

/** Whether every shipped migration is applied and none failed. */
export function isSchemaCurrent(inspection: DatabaseInspection): boolean {
  return (
    inspection.state === "managed" &&
    inspection.migrations.every(
      (migration) =>
        migration.state !== "pending" && migration.state !== "failed",
    )
  );
}

// ---------------------------------------------------------------------------
// Prisma CLI
// ---------------------------------------------------------------------------

/** Output kept from one CLI run; more is cut off. */
const OUTPUT_MAX = 64 * 1024;
const MIGRATE_TIMEOUT_MS = 10 * 60 * 1000;
const DIFF_TIMEOUT_MS = 2 * 60 * 1000;

export class DatabaseBusyError extends Error {
  constructor() {
    super("Another database operation is running.");
    this.name = "DatabaseBusyError";
  }
}

export class PrismaCliMissingError extends Error {
  constructor() {
    super(
      "The Prisma CLI was not found. Set PRISMA_CLI to the path of prisma/build/index.js.",
    );
    this.name = "PrismaCliMissingError";
  }
}

const globalForDatabase = globalThis as unknown as {
  stoccaDatabaseBusy: boolean | undefined;
};

/**
 * Runs `task` unless another schema operation is running. stocca runs as a
 * single process, so an in-process flag is enough.
 */
export async function withDatabaseLock<T>(task: () => Promise<T>): Promise<T> {
  if (globalForDatabase.stoccaDatabaseBusy) throw new DatabaseBusyError();
  globalForDatabase.stoccaDatabaseBusy = true;
  try {
    return await task();
  } finally {
    globalForDatabase.stoccaDatabaseBusy = false;
  }
}

export function isDatabaseBusy() {
  return globalForDatabase.stoccaDatabaseBusy === true;
}

function resolvePrismaCli(): string {
  const candidates = [
    // set in the Docker image, which ships a separate CLI install
    process.env.PRISMA_CLI,
    projectPath("node_modules", "prisma", "build", "index.js"),
  ];
  const cli = candidates.find(
    (candidate): candidate is string => !!candidate && existsSync(candidate),
  );
  if (!cli) throw new PrismaCliMissingError();
  return cli;
}

const ANSI_PATTERN = /\u001b\[[0-9;?]*[A-Za-z]/g;

type CliResult = { exitCode: number | null; output: string };

function runPrismaCli(args: string[], timeoutMs: number): Promise<CliResult> {
  const cli = resolvePrismaCli();

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NO_COLOR: "1",
        FORCE_COLOR: "0",
        CHECKPOINT_DISABLE: "1",
        PRISMA_HIDE_UPDATE_MESSAGE: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let output = "";
    let truncated = false;
    const collect = (chunk: Buffer) => {
      if (output.length >= OUTPUT_MAX) {
        truncated = true;
        return;
      }
      output += chunk.toString("utf8");
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);

    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      let text = output.replace(ANSI_PATTERN, "").trim();
      if (truncated) text += "\n…";
      resolve({ exitCode, output: text });
    });
  });
}

export type MigrationRun = {
  ok: boolean;
  /** Migrations that were applied by this run. */
  applied: string[];
  /** Output of `prisma migrate deploy`. */
  output: string;
  inspection: DatabaseInspection;
};

/**
 * Applies all pending migrations with `prisma migrate deploy`, which never
 * drops data and refuses to run while a migration is marked as failed.
 * Call it inside {@link withDatabaseLock}.
 */
export async function applyMigrations(): Promise<MigrationRun> {
  const before = await inspectDatabase();
  if (before.state === "unreachable" || before.state === "foreign") {
    return { ok: false, applied: [], output: "", inspection: before };
  }

  console.log("[database] Applying pending migrations...");
  const result = await runPrismaCli(
    ["migrate", "deploy", "--schema", schemaPath()],
    MIGRATE_TIMEOUT_MS,
  );
  const ok = result.exitCode === 0;
  if (ok) {
    console.log("[database] Migrations applied.");
  } else {
    console.error(
      `[database] prisma migrate deploy failed (exit code ${result.exitCode}):\n${result.output}`,
    );
  }

  const inspection = await inspectDatabase();
  rememberInspection(inspection);
  const wasApplied = new Set(
    before.state === "managed"
      ? before.migrations
          .filter((migration) => migration.state !== "pending")
          .map((migration) => migration.name)
      : [],
  );
  const applied =
    inspection.state === "managed"
      ? inspection.migrations
          .filter(
            (migration) =>
              migration.state === "applied" && !wasApplied.has(migration.name),
          )
          .map((migration) => migration.name)
      : [];

  return { ok, applied, output: result.output, inspection };
}

export type DriftCheck =
  /** The tables match `prisma/schema.prisma`. */
  | { state: "inSync" }
  /** They differ; `summary` lists the differences. */
  | { state: "drift"; summary: string }
  | { state: "error"; output: string };

/**
 * Compares the actual tables with `prisma/schema.prisma` (`prisma migrate
 * diff`). Read-only. Call it inside {@link withDatabaseLock}.
 */
export async function checkSchemaDrift(): Promise<DriftCheck> {
  const schema = schemaPath();
  const result = await runPrismaCli(
    [
      "migrate",
      "diff",
      // the database of DATABASE_URL, without passing the URL on the
      // command line
      "--from-schema-datasource",
      schema,
      "--to-schema-datamodel",
      schema,
      "--exit-code",
    ],
    DIFF_TIMEOUT_MS,
  );
  if (result.exitCode === 0) return { state: "inSync" };
  if (result.exitCode === 2) return { state: "drift", summary: result.output };
  console.error(
    `[database] prisma migrate diff failed (exit code ${result.exitCode}):\n${result.output}`,
  );
  return { state: "error", output: result.output };
}
