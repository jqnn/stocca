import { beforeEach, describe, expect, it, vi } from "vitest";
import type { db as appDb } from "~/server/db";

const listDirectoryUsers = vi.hoisted(() => vi.fn());
vi.mock("~/server/auth/directory", () => ({ listDirectoryUsers }));

import {
  getDirectorySyncProgress,
  runDirectorySync,
} from "~/server/directory-sync";

const LDAP = { id: 2, description: "Corp LDAP", type: "LDAP" };

function createDb(
  settings: { key: string; value: unknown }[],
  { aliceEmail = null }: { aliceEmail?: string | null } = {},
) {
  const tx = {
    user: {
      create: vi.fn(async ({ data }: { data: { userName: string } }) => ({
        id: 100,
        ...data,
      })),
    },
  };
  const db = {
    setting: {
      findMany: vi.fn(async ({ where }: { where: { key: { in: string[] } } }) =>
        settings.filter((row) => where.key.in.includes(row.key)),
      ),
      findUnique: vi.fn(
        async ({ where }: { where: { key: string } }) =>
          settings.find((row) => row.key === where.key) ?? null,
      ),
      upsert: vi.fn(async () => ({})),
    },
    authMethod: { findMany: vi.fn(async () => [LDAP]) },
    user: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        // lookup by user name
        if ("userName" in where) {
          return [
            {
              id: 1,
              userName: "alice",
              displayName: "Old Name",
              email: aliceEmail,
              authMethodId: LDAP.id,
            },
            {
              id: 3,
              userName: "carol",
              displayName: "Carol",
              email: null,
              authMethodId: 1, // local account with the same name
            },
          ];
        }
        // members of the auth method
        return [{ userName: "alice" }, { userName: "gone" }];
      }),
      // email lookup: only "taken@corp.test" belongs to someone else
      findFirst: vi.fn(async ({ where }: { where: { email?: string } }) =>
        where.email === "taken@corp.test" ? { id: 9 } : null,
      ),
      update: vi.fn(async () => ({})),
    },
    auditLog: { create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  return { db, tx };
}

beforeEach(() => {
  listDirectoryUsers.mockReset();
  listDirectoryUsers.mockResolvedValue([
    { userName: "alice", displayName: "Alice Liddell", email: null },
    { userName: "bob", displayName: "Bob", email: "bob@corp.test" },
    { userName: "carol", displayName: "Carol C.", email: null },
  ]);
});

describe("runDirectorySync", () => {
  it("updates display names but imports nobody by default", async () => {
    const { db, tx } = createDb([]);

    const result = await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "manual",
    });

    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { displayName: "Alice Liddell" },
    });
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(result?.methods[0]).toMatchObject({
      found: 3,
      created: 0,
      updated: 1,
      skipped: 1, // carol signs in locally
      missing: 1, // "gone"
      error: null,
    });
    expect(db.setting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: "state.directorySync" } }),
    );
  });

  it("imports new users with the default role", async () => {
    const { db, tx } = createDb([
      { key: "directorySyncImportUsers", value: true },
      { key: "defaultRole", value: "OPERATOR" },
    ]);

    const result = await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "schedule",
    });

    expect(tx.user.create).toHaveBeenCalledTimes(1);
    expect(tx.user.create).toHaveBeenCalledWith({
      data: {
        userName: "bob",
        displayName: "Bob",
        role: "OPERATOR",
        authMethodId: LDAP.id,
        password: null,
        email: "bob@corp.test",
      },
    });
    expect(result?.methods[0]?.created).toBe(1);
  });

  it("copies the directory's email address", async () => {
    listDirectoryUsers.mockResolvedValue([
      { userName: "alice", displayName: "Old Name", email: "alice@corp.test" },
    ]);
    const { db } = createDb([]);

    const result = await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "manual",
    });

    expect(db.user.update).toHaveBeenCalledTimes(1);
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { email: "alice@corp.test" },
    });
    expect(result?.methods[0]?.updated).toBe(1);
  });

  it("removes the address when the directory has none", async () => {
    listDirectoryUsers.mockResolvedValue([
      { userName: "alice", displayName: "Old Name", email: null },
    ]);
    const { db } = createDb([], { aliceEmail: "old@corp.test" });

    await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "manual",
    });

    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { email: null },
    });
  });

  it("keeps the old address when another user has the new one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    listDirectoryUsers.mockResolvedValue([
      { userName: "alice", displayName: "Old Name", email: "taken@corp.test" },
    ]);
    const { db } = createDb([], { aliceEmail: "old@corp.test" });

    const result = await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "manual",
    });

    expect(db.user.update).not.toHaveBeenCalled();
    expect(result?.methods[0]?.updated).toBe(0);
  });

  it("reports an unreachable directory instead of failing", async () => {
    listDirectoryUsers.mockRejectedValue(new Error("No controller reachable."));
    const { db } = createDb([]);

    const result = await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "manual",
    });

    expect(result?.methods[0]?.error).toBe("No controller reachable.");
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("retries one directory and keeps the results of the others", async () => {
    const other = {
      authMethodId: 5,
      description: "Branch AD",
      found: 7,
      created: 0,
      updated: 0,
      missing: 0,
      skipped: 0,
      error: null,
    };
    const last = {
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:01:00.000Z",
      trigger: "schedule",
      methods: [{ ...other, authMethodId: LDAP.id, error: "timeout" }, other],
    };
    const { db } = createDb([{ key: "state.directorySync", value: last }]);

    const result = await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "manual",
      authMethodId: LDAP.id,
    });

    expect(db.authMethod.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { type: { in: ["LDAP", "AD"] }, id: LDAP.id },
      }),
    );
    expect(result?.methods).toHaveLength(1);
    const [[saved]] = db.setting.upsert.mock.calls as unknown as [
      [{ update: { value: typeof last } }],
    ];
    // the schedule goes by the last full sync, so its time must not move
    expect(saved.update.value.finishedAt).toBe(last.finishedAt);
    expect(saved.update.value.methods).toEqual([
      expect.objectContaining({ authMethodId: LDAP.id, error: null, found: 3 }),
      other,
    ]);
  });

  it("reports its progress while it runs", async () => {
    const seen: unknown[] = [];
    listDirectoryUsers.mockImplementation(async () => {
      seen.push(getDirectorySyncProgress());
      return [{ userName: "alice", displayName: "New", email: null }];
    });
    const { db } = createDb([]);
    db.user.update.mockImplementation(async () => {
      seen.push(getDirectorySyncProgress());
      return {};
    });

    await runDirectorySync(db as unknown as typeof appDb, {
      trigger: "manual",
    });

    const directory = { current: 1, total: 1, description: LDAP.description };
    expect(seen).toEqual([
      { ...directory, users: null },
      { ...directory, users: { done: 0, total: 1 } },
    ]);
    expect(getDirectorySyncProgress()).toBeNull();
  });
});
