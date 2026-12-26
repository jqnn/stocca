import { describe, expect, it } from "vitest";
import { NO_ORDER, reopenOrder, settleOrder } from "~/server/pending-order";

const order = {
  orderedAt: new Date("2026-12-01T09:00:00Z"),
  orderedQuantity: 10,
  orderedById: 7,
};

describe("goods receipts and the pending order", () => {
  it("leaves stock without an order alone", () => {
    expect(settleOrder(NO_ORDER, 5)).toBeNull();
  });

  it("keeps the rest of a partial delivery on order", () => {
    expect(settleOrder(order, 4)).toEqual({
      settled: { ...order, orderedQuantity: 4 },
      open: { ...order, orderedQuantity: 6 },
    });
  });

  it("ends the order once everything has arrived", () => {
    expect(settleOrder(order, 10)).toEqual({ settled: order, open: NO_ORDER });
  });

  it("does not settle more than was ordered", () => {
    expect(settleOrder(order, 12)).toEqual({ settled: order, open: NO_ORDER });
  });

  it("ends an order without a quantity with the first receipt", () => {
    const unknown = { ...order, orderedQuantity: null };
    expect(settleOrder(unknown, 1)).toEqual({
      settled: unknown,
      open: NO_ORDER,
    });
  });
});

describe("reversing a receipt", () => {
  const settled = { ...order, orderedQuantity: 4 };

  it("puts the pieces back on the order that is still open", () => {
    expect(reopenOrder({ ...order, orderedQuantity: 6 }, settled)).toEqual(
      order,
    );
  });

  it("opens a finished order again", () => {
    expect(reopenOrder(NO_ORDER, settled)).toEqual(settled);
    const unknown = { ...order, orderedQuantity: null };
    expect(reopenOrder(NO_ORDER, unknown)).toEqual(unknown);
  });

  it("does not touch a newer order", () => {
    const newer = { ...order, orderedAt: new Date("2026-12-08T09:00:00Z") };
    expect(reopenOrder(newer, settled)).toBeNull();
  });

  it("changes nothing for a receipt without an order", () => {
    expect(reopenOrder(order, NO_ORDER)).toBeNull();
  });
});
