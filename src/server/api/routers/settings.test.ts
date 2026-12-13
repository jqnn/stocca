import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "~/lib/settings";
import { createTestCaller, makeSession, stubUser } from "~/test/trpc";

function adminCaller() {
  const { caller, db } = createTestCaller({ session: makeSession() });
  stubUser(db, { role: "ADMINISTRATOR" });
  db.setting.findMany.mockResolvedValue([]);
  db.$transaction.mockResolvedValue([] as never);
  db.auditLog.create.mockResolvedValue({} as never);
  return { caller, db };
}

describe("settings.update", () => {
  it("lets administrators change the rate limits", async () => {
    const { caller, db } = adminCaller();
    await expect(
      caller.settings.update({
        ...DEFAULT_SETTINGS,
        webRateLimitPerMinute: 600,
      }),
    ).resolves.toMatchObject({ webRateLimitPerMinute: 600 });
    expect(db.$transaction.mock.calls).toHaveLength(1);
  });

  it("rejects too low website limits", async () => {
    const { caller } = adminCaller();
    await expect(
      caller.settings.update({ ...DEFAULT_SETTINGS, webRateLimitPerMinute: 5 }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
