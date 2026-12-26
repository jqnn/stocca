/**
 * How goods receipts change the pending order of a stock row. A receipt takes
 * what arrived off the open quantity, so the rest of a partial delivery stays
 * on order. The booking keeps a copy of what it settled, which lets reversing
 * it open the order again.
 */

export type PendingOrder = {
  /** Null while nothing is on order. */
  orderedAt: Date | null;
  /** Pieces still to come; null if no quantity was noted. */
  orderedQuantity: number | null;
  orderedById: number | null;
};

export const NO_ORDER: PendingOrder = {
  orderedAt: null,
  orderedQuantity: null,
  orderedById: null,
};

/**
 * Counts a receipt against the order: the part it `settled` and what is still
 * `open`. Null if nothing was on order. Without a noted quantity nobody can
 * tell what is missing, so the first receipt ends the order.
 */
export function settleOrder(order: PendingOrder, received: number) {
  if (!order.orderedAt) return null;
  if (order.orderedQuantity === null) return { settled: order, open: NO_ORDER };
  const settled = Math.min(order.orderedQuantity, received);
  const rest = order.orderedQuantity - settled;
  return {
    settled: { ...order, orderedQuantity: settled },
    open: rest > 0 ? { ...order, orderedQuantity: rest } : NO_ORDER,
  };
}

/**
 * The order after reversing a receipt that had `settled` part of it, or null
 * if it stays as it is. A newer order is not touched.
 */
export function reopenOrder(
  current: PendingOrder,
  settled: PendingOrder,
): PendingOrder | null {
  if (!settled.orderedAt) return null;
  if (!current.orderedAt) return settled;
  if (
    current.orderedAt.getTime() !== settled.orderedAt.getTime() ||
    current.orderedQuantity === null ||
    settled.orderedQuantity === null
  ) {
    return null;
  }
  return {
    ...current,
    orderedQuantity: current.orderedQuantity + settled.orderedQuantity,
  };
}
