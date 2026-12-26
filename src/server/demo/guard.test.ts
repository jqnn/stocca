import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";
import { DEFAULT_SETTINGS } from "~/lib/settings";
import { createTestCaller, makeSession, type MockDb } from "~/test/trpc";

vi.mock("~/server/auth", () => ({ auth: vi.fn() }));

const IMAGE = "data:image/png;base64,iVBORw0KGgo=";
const ARTICLE = {
  name: "HDMI cable",
  categoryId: 1,
  unit: "PIECE" as const,
};

type Row<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

function callerAs(role: Role) {
  const { caller, db } = createTestCaller({ session: makeSession() });
  db.user.findUnique.mockResolvedValue({ id: 1, role } as Row<
    typeof db.user.findUnique
  >);
  db.setting.findMany.mockResolvedValue([]);
  return { caller, db };
}

/** Answers the next request's auth check, then the guard's lookup. */
function withTargetUser(db: MockDb, userName: string) {
  db.user.findUnique
    .mockResolvedValueOnce({ id: 1, role: "ADMINISTRATOR" } as Row<
      typeof db.user.findUnique
    >)
    .mockResolvedValueOnce({ userName } as Row<typeof db.user.findUnique>);
}

function storedArticle(
  db: MockDb,
  media: { image?: string; orderUrl?: string },
) {
  db.article.findUnique.mockResolvedValue({
    id: 5,
    code: "IT-00005",
    ...ARTICLE,
    image: media.image ?? null,
    orderUrl: media.orderUrl ?? null,
  } as Row<typeof db.article.findUnique>);
  db.article.update.mockResolvedValue({
    id: 5,
    code: "IT-00005",
    name: ARTICLE.name,
  } as Row<typeof db.article.update>);
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const restricted = { code: "FORBIDDEN", message: "demo-restricted" };

describe("demo mode guards", () => {
  it("protects the demo accounts from changes that lock visitors out", async () => {
    vi.stubEnv("DEMO", "true");
    const { caller, db } = callerAs("ADMINISTRATOR");

    for (const userName of ["admin", "demo"]) {
      withTargetUser(db, userName);
      await expect(
        caller.user.setActive({ id: 2, active: false }),
      ).rejects.toMatchObject(restricted);
      withTargetUser(db, userName);
      await expect(
        caller.user.updateRole({ id: 2, role: "USER" }),
      ).rejects.toMatchObject(restricted);
      withTargetUser(db, userName);
      await expect(
        caller.user.updateEmail({ id: 2, email: "evil@example.com" }),
      ).rejects.toMatchObject(restricted);
      withTargetUser(db, userName);
      await expect(
        caller.user.resetPassword({ id: 2, password: "12345678" }),
      ).rejects.toMatchObject(restricted);
      withTargetUser(db, userName);
      await expect(
        caller.profile.changePassword({
          currentPassword: "the shown one",
          newPassword: "12345678",
        }),
      ).rejects.toMatchObject(restricted);
    }
    expect(db.user.update.mock.calls).toHaveLength(0);
  });

  it("still allows changing other users", async () => {
    vi.stubEnv("DEMO", "true");
    const { caller, db } = callerAs("ADMINISTRATOR");
    withTargetUser(db, "l.krause");
    db.user.update.mockResolvedValue({} as Row<typeof db.user.update>);

    await caller.user.updateRole({ id: 3, role: "OPERATOR" });

    expect(db.user.update.mock.calls).toHaveLength(1);
  });

  it("does not restrict regular instances", async () => {
    const { caller, db } = callerAs("ADMINISTRATOR");
    withTargetUser(db, "demo");
    db.user.update.mockResolvedValue({} as Row<typeof db.user.update>);

    await caller.user.updateRole({ id: 2, role: "OPERATOR" });

    expect(db.user.update.mock.calls).toHaveLength(1);
  });

  it("blocks directory auth methods", async () => {
    vi.stubEnv("DEMO", "true");
    const { caller, db } = callerAs("ADMINISTRATOR");

    await expect(
      caller.authMethod.create({
        type: "LDAP",
        description: "evil",
        controllers: "ldap.example.com",
        baseDN: "dc=example,dc=com",
        usersDN: "",
        uidAttribute: "uid",
        accountSuffix: "",
        securityType: "NONE",
        port: 389,
        userName: "",
        password: "",
      }),
    ).rejects.toMatchObject(restricted);
    expect(db.authMethod.create.mock.calls).toHaveLength(0);

    db.authMethod.findUnique.mockResolvedValue({
      id: 7,
      type: "LDAP",
    } as Row<typeof db.authMethod.findUnique>);
    await expect(caller.authMethod.test({ id: 7 })).rejects.toMatchObject(
      restricted,
    );
  });

  it("disables the SMTP settings and test mails", async () => {
    vi.stubEnv("DEMO", "true");
    const { caller, db } = callerAs("ADMINISTRATOR");

    await expect(
      caller.mail.update({
        enabled: true,
        host: "smtp.attacker.example",
        port: 25,
        security: "NONE",
        user: "",
        password: "",
        clearPassword: false,
        from: "spam@example.com",
      }),
    ).rejects.toMatchObject(restricted);
    await expect(
      caller.mail.sendTest({ to: "victim@example.com" }),
    ).rejects.toMatchObject(restricted);
    expect(db.setting.upsert.mock.calls).toHaveLength(0);
  });

  it("locks the rate limits and the ticket link but not the other settings", async () => {
    vi.stubEnv("DEMO", "true");
    const { caller, db } = callerAs("ADMINISTRATOR");

    await expect(
      caller.settings.update({ ...DEFAULT_SETTINGS, webRateLimitPerMinute: 0 }),
    ).rejects.toMatchObject(restricted);
    // a visitor could lead the others to any website
    await expect(
      caller.settings.update({
        ...DEFAULT_SETTINGS,
        ticketUrlTemplate: "https://phishing.example.com/{ticket}",
      }),
    ).rejects.toMatchObject(restricted);
    expect(db.$transaction.mock.calls).toHaveLength(0);

    db.$transaction.mockResolvedValue([] as never);
    await expect(
      caller.settings.update({ ...DEFAULT_SETTINGS, barcodePrefix: "HW-" }),
    ).resolves.toMatchObject({ barcodePrefix: "HW-" });
  });

  it("rejects new article photos and order links", async () => {
    vi.stubEnv("DEMO", "true");
    const { caller, db } = callerAs("OPERATOR");

    await expect(
      caller.article.create({ ...ARTICLE, image: IMAGE }),
    ).rejects.toMatchObject(restricted);
    await expect(
      caller.article.create({ ...ARTICLE, orderUrl: "https://evil.example" }),
    ).rejects.toMatchObject(restricted);
    expect(db.article.create.mock.calls).toHaveLength(0);

    storedArticle(db, { orderUrl: "https://shop.example.com/p/1" });
    await expect(
      caller.article.update({ id: 5, ...ARTICLE, image: IMAGE }),
    ).rejects.toMatchObject(restricted);
    await expect(
      caller.article.update({
        id: 5,
        ...ARTICLE,
        orderUrl: "https://evil.example",
      }),
    ).rejects.toMatchObject(restricted);
    expect(db.article.update.mock.calls).toHaveLength(0);
  });

  it("keeps the sample photo and order link when editing other fields", async () => {
    vi.stubEnv("DEMO", "true");
    const { caller, db } = callerAs("OPERATOR");
    storedArticle(db, {
      image: IMAGE,
      orderUrl: "https://shop.example.com/p/1",
    });

    await caller.article.update({
      id: 5,
      ...ARTICLE,
      name: "HDMI cable 3 m",
      image: IMAGE,
      orderUrl: "https://shop.example.com/p/1",
    });
    // removing them is fine too
    await caller.article.update({ id: 5, ...ARTICLE, image: null });

    expect(db.article.update.mock.calls).toHaveLength(2);
  });

  it("allows photos and order links on regular instances", async () => {
    const { caller, db } = callerAs("OPERATOR");
    storedArticle(db, {});

    await caller.article.update({
      id: 5,
      ...ARTICLE,
      image: IMAGE,
      orderUrl: "https://shop.example.com/p/1",
    });

    expect(db.article.update.mock.calls).toHaveLength(1);
  });
});
