import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  compareMigrations,
  type DatabaseInspection,
  isSchemaCurrent,
  type MigrationRow,
  pendingMigrations,
  prismaErrorCode,
  scriptMatchesChecksum,
} from "./migrations";

const sha256 = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

const at = new Date("2026-12-01T10:00:00Z");

function row(
  name: string,
  script: string,
  overrides: Partial<MigrationRow> = {},
) {
  return {
    migration_name: name,
    checksum: sha256(script),
    finished_at: at,
    rolled_back_at: null,
    ...overrides,
  } satisfies MigrationRow;
}

describe("scriptMatchesChecksum", () => {
  it("matches the SHA-256 of the script, like Prisma", () => {
    const script = "CREATE TABLE a (id INT);\n";
    expect(scriptMatchesChecksum(script, sha256(script))).toBe(true);
    expect(scriptMatchesChecksum(script, sha256("other"))).toBe(false);
  });

  it("ignores line endings", () => {
    const unix = "CREATE TABLE a (id INT);\nCREATE TABLE b (id INT);\n";
    const windows = unix.replace(/\n/g, "\r\n");
    expect(scriptMatchesChecksum(windows, sha256(unix))).toBe(true);
    expect(scriptMatchesChecksum(unix, sha256(windows))).toBe(true);
  });
});

describe("compareMigrations", () => {
  const local = [
    { name: "20261213000000_inventory", script: "B" },
    { name: "0_init", script: "A" },
    { name: "20261220000000_next", script: "C" },
  ];

  it("lists shipped migrations in order with their state", () => {
    const result = compareMigrations(local, [
      row("0_init", "A"),
      row("20261213000000_inventory", "B"),
    ]);
    expect(result).toEqual([
      { name: "0_init", state: "applied", appliedAt: at },
      { name: "20261213000000_inventory", state: "applied", appliedAt: at },
      { name: "20261220000000_next", state: "pending", appliedAt: null },
    ]);
  });

  it("detects failed, modified and unknown migrations", () => {
    const result = compareMigrations(local, [
      row("0_init", "A"),
      row("20261213000000_inventory", "B (edited later)"),
      row("20261220000000_next", "C", { finished_at: null }),
      row("20270101000000_from_a_newer_version", "D"),
    ]);
    expect(result.map(({ name, state }) => [name, state])).toEqual([
      ["0_init", "applied"],
      ["20261213000000_inventory", "modified"],
      ["20261220000000_next", "failed"],
      ["20270101000000_from_a_newer_version", "unknown"],
    ]);
  });

  it("ignores rows marked as rolled back", () => {
    const result = compareMigrations(local, [
      row("0_init", "A"),
      row("20261213000000_inventory", "B"),
      row("20261220000000_next", "C", {
        finished_at: null,
        rolled_back_at: at,
      }),
    ]);
    expect(result[2]).toMatchObject({ state: "pending" });
  });

  it("counts a migration as applied when a retry finished", () => {
    const result = compareMigrations(local.slice(0, 2), [
      row("0_init", "A"),
      row("20261213000000_inventory", "B", {
        finished_at: null,
        rolled_back_at: at,
      }),
      row("20261213000000_inventory", "B"),
    ]);
    expect(result[1]).toMatchObject({ state: "applied" });
  });
});

describe("pendingMigrations / isSchemaCurrent", () => {
  it("only counts a managed database without pending or failed migrations as current", () => {
    expect(isSchemaCurrent({ state: "empty" })).toBe(false);
    expect(isSchemaCurrent({ state: "unreachable", code: "P1001" })).toBe(
      false,
    );
    expect(
      isSchemaCurrent({
        state: "managed",
        migrations: [
          { name: "a", state: "applied", appliedAt: at },
          { name: "b", state: "modified", appliedAt: at },
        ],
      }),
    ).toBe(true);

    const pending = {
      state: "managed",
      migrations: [
        { name: "a", state: "applied", appliedAt: at },
        { name: "b", state: "pending", appliedAt: null },
      ],
    } satisfies DatabaseInspection;
    expect(isSchemaCurrent(pending)).toBe(false);
    expect(pendingMigrations(pending)).toEqual(["b"]);
  });
});

describe("prismaErrorCode", () => {
  it("reads the code Prisma sets", () => {
    expect(prismaErrorCode({ errorCode: "P1000" })).toBe("P1000");
    expect(prismaErrorCode({ code: "P2002" })).toBe("P2002");
  });

  it("recognises connection errors without a code by their message", () => {
    expect(
      prismaErrorCode({
        errorCode: undefined,
        message: "Can't reach database server at `127.0.0.1:1`",
      }),
    ).toBe("P1001");
    expect(
      prismaErrorCode({
        message: "Database `stocca` does not exist on the database server",
      }),
    ).toBe("P1003");
    expect(prismaErrorCode(new Error("something else"))).toBeNull();
    expect(prismaErrorCode(null)).toBeNull();
  });
});
