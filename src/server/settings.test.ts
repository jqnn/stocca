import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, hasGlobalRole } from "~/lib/settings";
import { getSettings, updateSettings } from "~/server/settings";

function settingsDb(rows: { key: string; value: unknown }[]) {
  const setting = {
    findMany: vi.fn(async () => rows),
    upsert: vi.fn(async (args: unknown) => args),
  };
  const $transaction = vi.fn(async (operations: Promise<unknown>[]) =>
    Promise.all(operations),
  );
  const db = { setting, $transaction } as unknown as Parameters<
    typeof updateSettings
  >[0];
  return { db, upsert: setting.upsert, $transaction };
}

describe("getSettings", () => {
  it("returns the defaults without stored values", async () => {
    await expect(getSettings(settingsDb([]).db)).resolves.toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it("uses stored values and ignores invalid ones", async () => {
    const settings = await getSettings(
      settingsDb([
        { key: "warehouseCreationRole", value: "USER" },
        { key: "defaultRole", value: "NOT_A_ROLE" },
        { key: "directorySyncIntervalHours", value: 0 },
        { key: "auditRetentionDays", value: 90 },
      ]).db,
    );
    expect(settings).toEqual({
      ...DEFAULT_SETTINGS,
      warehouseCreationRole: "USER",
      auditRetentionDays: 90,
    });
  });
});

describe("updateSettings", () => {
  it("writes only the changed keys and reports them", async () => {
    const { db, upsert } = settingsDb([]);
    const { changed } = await updateSettings(db, {
      ...DEFAULT_SETTINGS,
      warehouseCreationRole: "USER",
    });

    expect(changed).toEqual([
      { key: "warehouseCreationRole", from: "OPERATOR", to: "USER" },
    ]);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith({
      where: { key: "warehouseCreationRole" },
      create: { key: "warehouseCreationRole", value: "USER" },
      update: { value: "USER" },
    });
  });

  it("writes nothing without changes", async () => {
    const { db, $transaction } = settingsDb([]);
    const { changed } = await updateSettings(db, DEFAULT_SETTINGS);
    expect(changed).toEqual([]);
    expect($transaction).not.toHaveBeenCalled();
  });
});

describe("hasGlobalRole", () => {
  it("ranks USER < OPERATOR < ADMINISTRATOR", () => {
    expect(hasGlobalRole("USER", "USER")).toBe(true);
    expect(hasGlobalRole("USER", "OPERATOR")).toBe(false);
    expect(hasGlobalRole("OPERATOR", "OPERATOR")).toBe(true);
    expect(hasGlobalRole("ADMINISTRATOR", "OPERATOR")).toBe(true);
    expect(hasGlobalRole("OPERATOR", "ADMINISTRATOR")).toBe(false);
  });
});
