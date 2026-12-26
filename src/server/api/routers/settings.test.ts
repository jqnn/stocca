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

  it("accepts only ticket addresses that name the ticket", async () => {
    const { caller } = adminCaller();
    const ticketUrlTemplate = "https://helpdesk.example.com/{ticket}";
    await expect(
      caller.settings.update({ ...DEFAULT_SETTINGS, ticketUrlTemplate }),
    ).resolves.toMatchObject({ ticketUrlTemplate });
    await expect(
      caller.settings.update({
        ...DEFAULT_SETTINGS,
        ticketUrlTemplate: "https://helpdesk.example.com/",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("recipient retention", () => {
  it("does not take a period that is a slip rather than a decision", async () => {
    const { caller } = adminCaller();
    const update = (recipientRetentionDays: number) =>
      caller.settings.update({ ...DEFAULT_SETTINGS, recipientRetentionDays });

    await expect(update(3)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(update(30)).resolves.toMatchObject({
      recipientRetentionDays: 30,
    });
    await expect(update(0)).resolves.toMatchObject({
      recipientRetentionDays: 0,
    });
  });

  it("applies the saved period, not one from the request", async () => {
    const { caller, db } = adminCaller();
    await expect(caller.settings.anonymizeRecipients()).resolves.toEqual({
      bookings: 0,
      reservations: 0,
    });
    // names are kept forever by default
    expect(db.booking.findMany.mock.calls).toHaveLength(0);
  });
});

describe("settings.shared", () => {
  it("tells every user only what the website shows them", async () => {
    const { caller, db } = createTestCaller({ session: makeSession() });
    stubUser(db, { role: "USER" });
    db.setting.findMany.mockResolvedValue([
      {
        key: "ticketUrlTemplate",
        value: "https://helpdesk.example.com/{ticket}",
        updatedAt: new Date(),
      },
    ]);
    await expect(caller.settings.shared()).resolves.toEqual({
      ticketUrlTemplate: "https://helpdesk.example.com/{ticket}",
    });
  });

  it("tells nothing to visitors", async () => {
    const { caller } = createTestCaller({ session: null });
    await expect(caller.settings.shared()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});
