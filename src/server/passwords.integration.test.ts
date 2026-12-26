/**
 * Changing and resetting passwords against a real MySQL/MariaDB. Runs only
 * with TEST_DATABASE_URL (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "~/server/auth/password";
import {
  clearLoginRateLimits,
  isLoginRateLimited,
  LOGIN_RATE_LIMIT,
  loginRateLimitKey,
  recordFailedLogin,
} from "~/server/auth/rate-limit";
import {
  createFixtures,
  openTransaction,
  type ApiCaller,
} from "~/test/database";

const url = process.env.TEST_DATABASE_URL;
const OLD = "the old password";
const NEW = "a better password";

describe.skipIf(!url)("passwords (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "pw");
  let oldHash: string;
  let directoryId: number;
  let admin: { id: number; userName: string };
  let asAdmin: ApiCaller;

  const localUser = () => fixtures.user("USER", { password: oldHash });
  const directoryUser = () =>
    fixtures.user("USER", { authMethodId: directoryId });
  const signIn = (userId: number) =>
    db.session.create({
      data: {
        userId,
        token: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
  const sessionsOf = async (userId: number) =>
    (await db.session.findMany({ where: { userId } })).map((row) => row.id);
  const accepts = async (userId: number, password: string) => {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    return (await verifyPassword(user.password!, password)).valid;
  };
  const auditOf = (targetId: number, action: string) =>
    db.auditLog.findMany({ where: { targetId, action } });

  beforeAll(async () => {
    oldHash = await hashPassword(OLD);
    directoryId = (
      await db.authMethod.create({
        data: { type: "AD", description: `AD ${fixtures.suffix}` },
      })
    ).id;
    admin = await fixtures.user("ADMINISTRATOR", { password: oldHash });
    asAdmin = fixtures.as(admin);
  });
  beforeEach(() => clearLoginRateLimits());
  afterAll(() => db.$disconnect());

  describe("changing the own password", () => {
    it("replaces it and signs out everywhere else", async () => {
      const user = await localUser();
      const here = await signIn(user.id);
      await signIn(user.id);

      await fixtures
        .as(user, here)
        .profile.changePassword({ currentPassword: OLD, newPassword: NEW });

      expect(await accepts(user.id, NEW)).toBe(true);
      expect(await accepts(user.id, OLD)).toBe(false);
      expect(await sessionsOf(user.id)).toEqual([here.id]);

      const entries = await auditOf(user.id, "USER_PASSWORD_CHANGED");
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ actorId: user.id, details: null });
    });

    it("needs the current password", async () => {
      const user = await localUser();
      const other = await signIn(user.id);
      await expect(
        fixtures
          .as(user)
          .profile.changePassword({ currentPassword: "?", newPassword: NEW }),
      ).rejects.toMatchObject({ message: "WRONG_PASSWORD" });
      expect(await accepts(user.id, OLD)).toBe(true);
      expect(await sessionsOf(user.id)).toEqual([other.id]);
    });

    it("cannot be used to guess the password", async () => {
      const user = await localUser();
      const change = (currentPassword: string) =>
        fixtures
          .as(user)
          .profile.changePassword({ currentPassword, newPassword: NEW });
      for (let i = 0; i < LOGIN_RATE_LIMIT.maxFailures; i++) {
        await expect(change(`guess ${i}`)).rejects.toMatchObject({
          message: "WRONG_PASSWORD",
        });
      }
      await expect(change(OLD)).rejects.toMatchObject({
        message: "TOO_MANY_ATTEMPTS",
      });
      expect(await accepts(user.id, OLD)).toBe(true);
    });

    it("needs a new one that is really new", async () => {
      const user = await localUser();
      await expect(
        fixtures
          .as(user)
          .profile.changePassword({ currentPassword: OLD, newPassword: OLD }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("is left to the directory for its accounts", async () => {
      const [local, directory] = [await localUser(), await directoryUser()];
      expect(await fixtures.as(local).profile.get()).toMatchObject({
        localAccount: true,
      });
      const api = fixtures.as(directory);
      expect(await api.profile.get()).toMatchObject({ localAccount: false });
      await expect(
        api.profile.changePassword({ currentPassword: OLD, newPassword: NEW }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });

  describe("resetting a password", () => {
    it("sets a new one, ends the sessions and lifts the lock", async () => {
      const user = await localUser();
      await signIn(user.id);
      // after too many wrong passwords, the right one would not help either
      const key = loginRateLimitKey(user.userName, "10.0.0.1");
      for (let i = 0; i < LOGIN_RATE_LIMIT.maxFailures; i++) {
        recordFailedLogin(key);
      }

      await asAdmin.user.resetPassword({ id: user.id, password: NEW });

      expect(await accepts(user.id, NEW)).toBe(true);
      expect(await sessionsOf(user.id)).toEqual([]);
      expect(isLoginRateLimited(key)).toBe(false);
      const entries = await auditOf(user.id, "USER_PASSWORD_RESET");
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        actorId: admin.id,
        targetName: user.userName,
        details: null,
      });
    });

    it("is no way around the current password for the own account", async () => {
      await expect(
        asAdmin.user.resetPassword({ id: admin.id, password: NEW }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await accepts(admin.id, OLD)).toBe(true);
    });

    it("is not possible for accounts of a directory", async () => {
      const user = await directoryUser();
      await expect(
        asAdmin.user.resetPassword({ id: user.id, password: NEW }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(
        (await db.user.findUniqueOrThrow({ where: { id: user.id } })).password,
      ).toBeNull();
    });

    it("reports unknown users", async () => {
      await expect(
        asAdmin.user.resetPassword({ id: 2_000_000_000, password: NEW }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  type User = Awaited<ReturnType<typeof localUser>>;
  it.each([
    [
      "changed",
      (user: User) =>
        fixtures
          .as(user)
          .profile.changePassword({ currentPassword: OLD, newPassword: NEW }),
    ],
    [
      "reset",
      (user: User) =>
        asAdmin.user.resetPassword({ id: user.id, password: NEW }),
    ],
  ])("can be %s while a browser extends its session", async (_, replace) => {
    const user = await localUser();
    const { id } = await signIn(user.id);
    // the row of the user is taken, so the change has begun but cannot go on
    const finish = await openTransaction(
      db,
      (tx) =>
        tx.$queryRaw`SELECT id FROM User WHERE id = ${user.id} FOR UPDATE`,
    );
    const replacing = replace(user);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await db.session.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() + 120_000) },
    });
    await finish();
    await replacing;
    expect(await accepts(user.id, NEW)).toBe(true);
    expect(await sessionsOf(user.id)).toEqual([]);
  });
});
