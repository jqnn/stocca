import { inventoryErrorOf } from "~/lib/inventory-errors";
import type { Translator } from "~/lib/i18n";
import { showToast } from "~/lib/utils";
import { isDemoRestrictedError } from "~/lib/demo";
import { describeError } from "~/lib/load-error";
import { isRateLimitedError } from "~/lib/rate-limit";

/**
 * The translated explanation of an inventory error (or of an action that is
 * disabled in demo mode), if it is one.
 */
export function inventoryErrorMessage(t: Translator, error: unknown) {
  if (isDemoRestrictedError(error)) return t("demo.restricted");
  const code = inventoryErrorOf(error);
  return code ? t(`inventory.errors.${code}`) : null;
}

/** Explains a failed action as a toast: what is wrong and what to do. */
export function showInventoryError(t: Translator, error: unknown) {
  // the rate limit shows its own toast (see `TRPCReactProvider`)
  if (isRateLimitedError(error)) return;
  showToast(
    t("errors.actionFailed"),
    inventoryErrorMessage(t, error) ?? describeError(t, error),
    { duration: 6_000 },
  );
}
