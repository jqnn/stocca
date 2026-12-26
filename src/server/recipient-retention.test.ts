import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runRecipientRetention } from "~/server/recipient-retention";

const NOW = new Date("2026-12-10T07:00:00Z");
const HOUR = 60 * 60 * 1000;

/** A database whose settings and last run are given; nothing is expired. */
function retentionDb(options: { days?: number; lastRun?: Date }) {
  const findMany = vi.fn(async () => [] as { id: number }[]);
  const upsert = vi.fn(async (args: unknown) => args);
  const db = {
    setting: {
      findMany: vi.fn(async () =>
        options.days === undefined
          ? []
          : [{ key: "recipientRetentionDays", value: options.days }],
      ),
      findUnique: vi.fn(async () =>
        options.lastRun
          ? {
              value: {
                at: options.lastRun.toISOString(),
                bookings: 0,
                reservations: 0,
              },
            }
          : null,
      ),
      upsert,
    },
    booking: { findMany },
    reservation: { findMany: vi.fn(async () => []) },
  } as unknown as Parameters<typeof runRecipientRetention>[0];
  return { db, findMany, upsert };
}

describe("runRecipientRetention", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps every name by default", async () => {
    const { db, findMany, upsert } = retentionDb({});
    await runRecipientRetention(db, NOW);
    expect(findMany).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("looks for old names and remembers the run", async () => {
    const { db, findMany, upsert } = retentionDb({ days: 365 });
    await runRecipientRetention(db, NOW);
    expect(findMany).toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: {
          value: { at: NOW.toISOString(), bookings: 0, reservations: 0 },
        },
      }),
    );
  });

  it("rests between two runs", async () => {
    const early = retentionDb({
      days: 365,
      lastRun: new Date(NOW.getTime() - HOUR),
    });
    await runRecipientRetention(early.db, NOW);
    expect(early.findMany).not.toHaveBeenCalled();

    const due = retentionDb({
      days: 365,
      lastRun: new Date(NOW.getTime() - 25 * HOUR),
    });
    await runRecipientRetention(due.db, NOW);
    expect(due.findMany).toHaveBeenCalled();
  });

  it("reports an error instead of stopping the other jobs", async () => {
    const { db, findMany } = retentionDb({ days: 365 });
    findMany.mockRejectedValue(new Error("connection lost"));
    await expect(runRecipientRetention(db, NOW)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});
