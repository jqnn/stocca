/**
 * Machine-readable messages of the inventory errors the UI explains to the
 * user (see `inventoryErrorKey`). Client-safe.
 */
export const INVENTORY_ERRORS = {
  /** Bookings are not possible in an archived warehouse. */
  WAREHOUSE_ARCHIVED: "WAREHOUSE_ARCHIVED",
  /** A deactivated article cannot be booked (only counted by a manager). */
  ARTICLE_INACTIVE: "ARTICLE_INACTIVE",
  /** Reversals cannot be reversed; book again instead. */
  NOT_REVERSIBLE: "NOT_REVERSIBLE",
  ALREADY_REVERSED: "ALREADY_REVERSED",
  /** Staff may only reverse their own bookings within the reversal window. */
  REVERSAL_WINDOW_CLOSED: "REVERSAL_WINDOW_CLOSED",
  /** A warehouse can only be archived when all its stock is zero. */
  WAREHOUSE_NOT_EMPTY: "WAREHOUSE_NOT_EMPTY",
  /** The last manager of a warehouse cannot be demoted. */
  LAST_MANAGER: "LAST_MANAGER",
  /** Categories that still have articles cannot be deleted. */
  CATEGORY_IN_USE: "CATEGORY_IN_USE",
  WAREHOUSE_NAME_TAKEN: "WAREHOUSE_NAME_TAKEN",
  CATEGORY_NAME_TAKEN: "CATEGORY_NAME_TAKEN",
  /** Another article already has this barcode. */
  CODE_TAKEN: "CODE_TAKEN",
  /** Mail is not configured or switched off. */
  MAIL_DISABLED: "MAIL_DISABLED",
  MAIL_FAILED: "MAIL_FAILED",
  /** Only one stocktake per warehouse may be open. */
  STOCKTAKE_OPEN_EXISTS: "STOCKTAKE_OPEN_EXISTS",
  /** The stocktake was completed or cancelled. */
  STOCKTAKE_CLOSED: "STOCKTAKE_CLOSED",
  /** A kit without articles cannot be booked. */
  KIT_EMPTY: "KIT_EMPTY",
  /** The reservation was fulfilled or cancelled. */
  RESERVATION_CLOSED: "RESERVATION_CLOSED",
  /** A reservation without articles cannot be fulfilled. */
  RESERVATION_EMPTY: "RESERVATION_EMPTY",
  /** The REST API is switched off in the settings. */
  API_DISABLED: "API_DISABLED",
} as const;

export type InventoryError = keyof typeof INVENTORY_ERRORS;

/** The inventory error code of a (tRPC) error, if it is one. */
export function inventoryErrorOf(error: unknown): InventoryError | null {
  if (!(error instanceof Error)) return null;
  return error.message in INVENTORY_ERRORS
    ? (error.message as InventoryError)
    : null;
}
