import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { toast } from "sonner";
import type { Role, WarehouseRole } from "@prisma/client";
import type { MessageKey, Translator as TranslationFunction } from "~/lib/i18n";
import { wasRecentlyRateLimited } from "~/lib/rate-limit";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Up to two initials of a name. Spaces and hyphens separate words:
 * "Lena Krause" -> "LK", "Lager-Team" -> "LT", "admin" -> "AD".
 */
export function initialsOf(name: string) {
  const parts = name
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  const letters =
    parts.length > 1
      ? `${parts[0]![0]}${parts[parts.length - 1]![0]}`
      : name.trim().slice(0, 2);
  return letters.toUpperCase();
}

export function showToast(
  title: string,
  description: string | null = null,
  { duration = 2500 }: { duration?: number } = {},
) {
  toast(title, {
    description: description ?? null,
    duration,
  });
}

export function showErrorToast(t: TranslationFunction, message?: MessageKey) {
  // the rate limit shows its own toast (see `TRPCReactProvider`)
  if (!message && wasRecentlyRateLimited()) return;
  showToast(
    t("errors.actionFailed"),
    message ? t(message) : t("errors.kinds.server"),
    { duration: 6_000 },
  );
}

export function beautifyRole(t: TranslationFunction, role: Role) {
  return t(`common.roles.${role.toLowerCase() as Lowercase<Role>}`);
}

export function beautifyWarehouseRole(
  t: TranslationFunction,
  role: WarehouseRole,
) {
  return t(
    `common.warehouseRoles.${role.toLowerCase() as Lowercase<WarehouseRole>}`,
  );
}
