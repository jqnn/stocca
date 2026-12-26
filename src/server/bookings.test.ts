import { describe, expect, it } from "vitest";
import { articleCode } from "~/lib/article-code";
import {
  canStillUndo,
  reversalDenial,
  signedQuantity,
  stockWarnings,
} from "~/server/bookings";

const NOW = new Date("2026-12-13T10:00:00Z");
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000);

describe("booking rules", () => {
  it("withdrawals reduce the stock, everything else adds to it", () => {
    expect(signedQuantity("WITHDRAWAL", 3)).toBe(-3);
    expect(signedQuantity("RECEIPT", 3)).toBe(3);
    expect(signedQuantity("INITIAL", 3)).toBe(3);
    expect(signedQuantity("RETURN", 3)).toBe(3);
  });

  it("warns below the minimum and at negative stock", () => {
    expect(stockWarnings({ quantity: 2, minQuantity: 5 })).toEqual({
      negative: false,
      belowMinimum: true,
    });
    expect(stockWarnings({ quantity: 5, minQuantity: 5 }).belowMinimum).toBe(
      false,
    );
    // 0 means no minimum
    expect(stockWarnings({ quantity: 0, minQuantity: 0 }).belowMinimum).toBe(
      false,
    );
    expect(stockWarnings({ quantity: -1, minQuantity: 0 }).negative).toBe(true);
  });

  it("builds the barcode from prefix and padded id", () => {
    expect(articleCode("IT-", 42)).toBe("IT-00042");
    expect(articleCode("", 7)).toBe("00007");
    expect(articleCode("X", 1234567)).toBe("X1234567");
  });
});

describe("reversals", () => {
  const own = {
    type: "WITHDRAWAL" as const,
    userId: 5,
    createdAt: minutesAgo(3),
    reversed: false,
  };
  const staff = {
    userId: 5,
    role: "STAFF" as const,
    windowMinutes: 10,
    now: NOW,
  };

  it("lets staff undo their own bookings inside the window", () => {
    expect(reversalDenial(own, staff)).toBeNull();
    expect(reversalDenial({ ...own, createdAt: minutesAgo(11) }, staff)).toBe(
      "REVERSAL_WINDOW_CLOSED",
    );
    // 0 turns undoing off for staff
    expect(reversalDenial(own, { ...staff, windowMinutes: 0 })).toBe(
      "REVERSAL_WINDOW_CLOSED",
    );
  });

  it("does not let staff reverse bookings of others", () => {
    expect(reversalDenial({ ...own, userId: 6 }, staff)).toBe("FORBIDDEN");
    expect(reversalDenial({ ...own, userId: null }, staff)).toBe("FORBIDDEN");
  });

  it("lets managers reverse any booking at any time", () => {
    const manager = { ...staff, role: "MANAGER" as const, windowMinutes: 0 };
    expect(
      reversalDenial(
        { ...own, userId: 6, createdAt: minutesAgo(10_000) },
        manager,
      ),
    ).toBeNull();
  });

  it("never lets readers reverse", () => {
    expect(reversalDenial(own, { ...staff, role: "READER" })).toBe("FORBIDDEN");
  });

  it("refuses reversing a reversal or reversing twice", () => {
    const manager = { ...staff, role: "MANAGER" as const };
    expect(reversalDenial({ ...own, type: "REVERSAL" }, manager)).toBe(
      "NOT_REVERSIBLE",
    );
    expect(reversalDenial({ ...own, reversed: true }, manager)).toBe(
      "ALREADY_REVERSED",
    );
  });

  it("computes the undo window", () => {
    expect(canStillUndo(minutesAgo(10), 10, NOW)).toBe(true);
    expect(canStillUndo(minutesAgo(10.01), 10, NOW)).toBe(false);
    expect(canStillUndo(NOW, 0, NOW)).toBe(false);
  });
});
