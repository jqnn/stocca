import { inventoryErrorOf } from "~/lib/inventory-errors";
import type { Translator } from "~/lib/i18n";
import { showErrorToast, showToast } from "~/lib/utils";
import { isDemoRestrictedError } from "~/lib/demo";

/**
 * The translated explanation of an inventory error (or of an action that is
 * disabled in demo mode), if it is one.
 */
export function inventoryErrorMessage(t: Translator, error: unknown) {
  if (isDemoRestrictedError(error)) return t("demo.restricted");
  const code = inventoryErrorOf(error);
  return code ? t(`inventory.errors.${code}`) : null;
}

/** Shows an inventory error as a toast; other errors get the generic one. */
export function showInventoryError(t: Translator, error: unknown) {
  const message = inventoryErrorMessage(t, error);
  if (message) {
    showToast(t("errors.unexpected.title"), message);
  } else if (error instanceof Error && error.message === "FORBIDDEN") {
    showToast(t("errors.unexpected.title"), t("inventory.errors.FORBIDDEN"));
  } else {
    showErrorToast(t);
  }
}
