/**
 * Reorder rules, shared by the reorder list, the article page and the daily
 * email. Client-safe.
 */

export type ReorderState = {
  /** Stock on hand. */
  quantity: number;
  /** Part of the stock held by open reservations. */
  reserved?: number;
  /** 0 means no minimum. */
  minQuantity: number;
  /** 0 means no target. */
  targetQuantity: number;
};

/** Stock that is not held by a reservation. */
export function availableOf({ quantity, reserved = 0 }: ReorderState) {
  return quantity - reserved;
}

/** Whether the article needs reordering: available stock below the minimum. */
export function needsReorder(state: ReorderState) {
  return state.minQuantity > 0 && availableOf(state) < state.minQuantity;
}

/**
 * Suggested order quantity: fill the available stock up to the target, or
 * up to the minimum without one. At least 1.
 */
export function reorderSuggestion(state: ReorderState) {
  const goal =
    state.targetQuantity > 0
      ? Math.max(state.targetQuantity, state.minQuantity)
      : state.minQuantity;
  return Math.max(goal - availableOf(state), 1);
}

/**
 * Stock another warehouse can give away without falling below its own
 * minimum.
 */
export function surplusOf(state: ReorderState) {
  return Math.max(availableOf(state) - state.minQuantity, 0);
}
