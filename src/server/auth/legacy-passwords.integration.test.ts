/**
 * Upgrade of legacy password hashes against a real MySQL/MariaDB. Runs only
 * with TEST_DATABASE_URL pointing at a disposable database with the migrations
 * applied.
 */
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { upgradeLegacyPasswordHashes } from "~/server/auth/legacy-passwords";
import { hashPassword, verifyPassword } from "~/server/auth/password";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("legacy password upgrade (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const suffix = Date.now().toString(36);
  let authMethodId: number;

  const createUser = (name: string, password: string | null) =>
    db.user.create({
      data: { userName: `${name}-${suffix}`, authMethodId, password },
    });
  const storedHash = async (id: number) =>
    (await db.user.findUniqueOrThrow({ where: { id } })).password;

  beforeAll(async () => {
    authMethodId = (
      await db.authMethod.create({ data: { description: `legacy-${suffix}` } })
    ).id;
  });
  afterAll(() => db.$disconnect());

  it("replaces only legacy hashes and keeps every password working", async () => {
    const digest = createHash("sha256").update("old secret").digest("hex");
    const argon2 = await hashPassword("new secret");
    const legacy = await createUser("legacy", digest);
    const current = await createUser("current", argon2);
    const directory = await createUser("directory", null);

    expect(await upgradeLegacyPasswordHashes(db)).toBeGreaterThanOrEqual(1);

    const upgraded = await storedHash(legacy.id);
    expect(upgraded).toMatch(/^sha256:\$argon2id\$/);
    expect(await verifyPassword(upgraded!, "old secret")).toEqual({
      valid: true,
      needsRehash: true,
    });
    expect(await storedHash(current.id)).toBe(argon2);
    expect(await storedHash(directory.id)).toBeNull();

    // a second start has nothing left to do
    expect(await upgradeLegacyPasswordHashes(db)).toBe(0);
    expect(await storedHash(legacy.id)).toBe(upgraded);
  });
});
