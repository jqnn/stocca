/**
 * Editing LDAP/AD methods against a real MySQL/MariaDB. Runs only with
 * TEST_DATABASE_URL (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFixtures, type ApiCaller } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;
const SECRET = "the bind password";

describe.skipIf(!url)("directory methods (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "am");
  let api: ApiCaller;
  let id: number;
  let count = 0;

  /** The stored values, as the form sends them when nothing was changed. */
  let unchanged: Parameters<ApiCaller["authMethod"]["update"]>[0];

  const stored = () => db.authMethod.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    api = fixtures.as(await fixtures.user("ADMINISTRATOR"));
  });
  beforeEach(async () => {
    const values = {
      type: "AD" as const,
      description: `AD ${fixtures.suffix}-${++count}`,
      controllers: "dc1.example.com",
      baseDN: "DC=example,DC=com",
      usersDN: "",
      uidAttribute: "",
      accountSuffix: "@example.com",
      securityType: "TLS" as const,
      port: 389,
      userName: "stocca",
    };
    id = (await db.authMethod.create({ data: { ...values, password: SECRET } }))
      .id;
    unchanged = { ...values, id, password: "" };
  });
  afterAll(() => db.$disconnect());

  it("keeps the password unless a new one is entered", async () => {
    const saved = await api.authMethod.update({
      ...unchanged,
      baseDN: "OU=Staff,DC=example,DC=com",
    });
    expect(saved).toMatchObject({ id, baseDN: "OU=Staff,DC=example,DC=com" });
    expect(saved).not.toHaveProperty("password");
    expect((await stored()).password).toBe(SECRET);

    await api.authMethod.update({
      ...unchanged,
      baseDN: "OU=Staff,DC=example,DC=com",
      password: "the next password",
    });
    expect((await stored()).password).toBe("the next password");

    // the log says what was changed, never the values
    const entries = await db.auditLog.findMany({
      where: { action: "AUTH_METHOD_UPDATED", targetId: id },
      orderBy: { id: "asc" },
    });
    expect(entries.map((entry) => entry.details)).toEqual([
      { fields: ["baseDN"] },
      { fields: ["password"] },
    ]);
  });

  it("writes nothing to the log if nothing was changed", async () => {
    await api.authMethod.update(unchanged);
    expect(
      await db.auditLog.count({
        where: { action: "AUTH_METHOD_UPDATED", targetId: id },
      }),
    ).toBe(0);
  });

  it.each([
    ["server", { controllers: "dc1.example.com, dc9.example.org" }],
    ["port", { port: 1389 }],
    ["encryption", { securityType: "NONE" as const }],
  ])("does not send the stored password to another %s", async (_, change) => {
    const before = await stored();
    await expect(
      api.authMethod.update({ ...unchanged, ...change }),
    ).rejects.toMatchObject({ message: "BIND_PASSWORD_REQUIRED" });
    expect(await stored()).toEqual(before);

    await api.authMethod.update({
      ...unchanged,
      ...change,
      password: "entered again",
    });
    expect(await stored()).toMatchObject({
      ...change,
      password: "entered again",
    });
  });

  it("does not turn a method into another type", async () => {
    await expect(
      api.authMethod.update({
        ...unchanged,
        type: "LDAP",
        uidAttribute: "uid",
        usersDN: "OU=Staff,DC=example,DC=com",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const local = await db.authMethod.findFirstOrThrow({
      where: { type: "LOCAL" },
    });
    await expect(
      api.authMethod.update({ ...unchanged, id: local.id }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      await db.authMethod.findUniqueOrThrow({ where: { id: local.id } }),
    ).toEqual(local);
  });

  it("needs a description of its own", async () => {
    const other = await db.authMethod.create({
      data: { type: "AD", description: `other ${fixtures.suffix}` },
    });
    await expect(
      api.authMethod.update({ ...unchanged, description: other.description }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("reports unknown methods", async () => {
    await expect(
      api.authMethod.update({ ...unchanged, id: 2_000_000_000 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
