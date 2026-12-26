import { describe, expect, it } from "vitest";
import {
  availableOf,
  needsReorder,
  reorderSuggestion,
  surplusOf,
} from "~/lib/reorder";

describe("reorder rules", () => {
  it("fills up to the minimum without a target", () => {
    expect(
      reorderSuggestion({ quantity: 3, minQuantity: 10, targetQuantity: 0 }),
    ).toBe(7);
  });

  it("fills up to the target when one is set", () => {
    expect(
      reorderSuggestion({ quantity: 3, minQuantity: 10, targetQuantity: 25 }),
    ).toBe(22);
  });

  it("never fills below the minimum, even with a lower target", () => {
    expect(
      reorderSuggestion({ quantity: 3, minQuantity: 10, targetQuantity: 5 }),
    ).toBe(7);
  });

  it("counts negative stock and reservations", () => {
    expect(
      reorderSuggestion({ quantity: -2, minQuantity: 5, targetQuantity: 10 }),
    ).toBe(12);
    expect(
      reorderSuggestion({
        quantity: 8,
        reserved: 6,
        minQuantity: 5,
        targetQuantity: 10,
      }),
    ).toBe(8);
  });

  it("suggests at least one", () => {
    expect(
      reorderSuggestion({ quantity: 30, minQuantity: 10, targetQuantity: 20 }),
    ).toBe(1);
  });

  it("needs a reorder when the available stock is below the minimum", () => {
    expect(
      needsReorder({ quantity: 9, minQuantity: 10, targetQuantity: 0 }),
    ).toBe(true);
    expect(
      needsReorder({ quantity: 10, minQuantity: 10, targetQuantity: 0 }),
    ).toBe(false);
    expect(
      needsReorder({
        quantity: 12,
        reserved: 3,
        minQuantity: 10,
        targetQuantity: 0,
      }),
    ).toBe(true);
    expect(
      needsReorder({ quantity: -5, minQuantity: 0, targetQuantity: 0 }),
    ).toBe(false);
    expect(
      availableOf({ quantity: 4, minQuantity: 0, targetQuantity: 0 }),
    ).toBe(4);
  });

  it("can only give away what it does not need itself", () => {
    const state = { quantity: 20, minQuantity: 5, targetQuantity: 15 };
    expect(surplusOf(state)).toBe(15);
    expect(surplusOf({ ...state, reserved: 12 })).toBe(3);
    expect(surplusOf({ ...state, reserved: 18 })).toBe(0);
    // no minimum: everything that is free
    expect(surplusOf({ ...state, minQuantity: 0 })).toBe(20);
    expect(surplusOf({ ...state, quantity: -3, minQuantity: 0 })).toBe(0);
  });
});
