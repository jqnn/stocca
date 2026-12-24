/**
 * What the list pages ask for before anything is filtered. The sidebar loads
 * exactly this ahead of time (see `useWarmPage`), so it must match the first
 * requests of the views; otherwise their data is loaded twice.
 */
export const FIRST_ARTICLES = {
  categoryId: null,
  unprintedOnly: false,
  includeInactive: false,
};

export const FIRST_STOCK = {
  warehouseId: null,
  categoryId: null,
  filter: "all",
} as const;

export const FIRST_BOOKINGS = {
  warehouseId: null,
  type: null,
  userId: null,
  search: null,
  from: null,
  to: null,
  limit: 50,
};
