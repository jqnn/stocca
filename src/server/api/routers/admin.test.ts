import { describe, expect, it } from "vitest";
import { createTestCaller, makeSession, stubUser } from "~/test/trpc";

function adminCaller(methods: { authMethodId: number; error?: string }[]) {
  const { caller, db } = createTestCaller({ session: makeSession() });
  stubUser(db, { role: "ADMINISTRATOR" });
  db.setting.findUnique.mockResolvedValue({ value: { methods } } as never);
  db.authMethod.count.mockResolvedValue(1);
  db.webhook.count.mockResolvedValue(2);
  return { caller, db };
}

describe("admin.attention", () => {
  it("counts only directories whose last sync failed", async () => {
    const { caller, db } = adminCaller([
      { authMethodId: 2, error: "connection refused" },
      { authMethodId: 3 },
    ]);
    await expect(caller.admin.attention()).resolves.toEqual({
      directories: 1,
      webhooks: 2,
    });
    expect(db.authMethod.count.mock.calls[0]?.[0]).toEqual({
      where: { id: { in: [2] } },
    });
  });

  it("reports nothing for directories after a clean sync", async () => {
    const { caller, db } = adminCaller([{ authMethodId: 2 }]);
    await expect(caller.admin.attention()).resolves.toMatchObject({
      directories: 0,
    });
    expect(db.authMethod.count.mock.calls).toHaveLength(0);
  });

  it("is closed to everyone else", async () => {
    const { caller, db } = createTestCaller({ session: makeSession() });
    stubUser(db, { role: "OPERATOR" });
    await expect(caller.admin.attention()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
