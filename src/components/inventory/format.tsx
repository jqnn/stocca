"use client";

import type { BookingType, Unit } from "@prisma/client";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "~/lib/utils";

/**
 * Quantity with its unit; red when negative, amber when the part that is not
 * reserved is below the minimum. Hovering tells how much is reserved, because
 * "4" can be too little for a minimum of 3.
 */
export function Quantity({
  value,
  unit,
  minQuantity = 0,
  reserved = 0,
  signed = false,
  className,
}: {
  value: number;
  unit?: Unit;
  minQuantity?: number;
  /** Part of `value` held by open reservations. */
  reserved?: number;
  /** Shows a leading + for positive changes (journal). */
  signed?: boolean;
  className?: string;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const below = minQuantity > 0 && value - reserved < minQuantity;
  return (
    <span
      title={
        reserved > 0
          ? t("inventory.scan.reservedShort", { reserved })
          : undefined
      }
      className={cn(
        "tabular-nums",
        value < 0 && !signed && "text-destructive font-medium",
        below && value >= 0 && "font-medium text-amber-600 dark:text-amber-400",
        signed && value > 0 && "text-emerald-700 dark:text-emerald-400",
        signed && value < 0 && "text-destructive",
        className,
      )}
    >
      {signed && value > 0 ? "+" : ""}
      {format.number(value)}
      {unit && (
        <span className="text-muted-foreground ml-1 font-normal">
          {t(`common.units.${unit}`)}
        </span>
      )}
    </span>
  );
}

/**
 * How much of a quantity is reserved; nothing without reservations. Wraps in
 * a narrow table instead of making it wider.
 */
export function ReservedNote({
  reserved = 0,
  className,
}: {
  reserved?: number;
  className?: string;
}) {
  const t = useTranslations("inventory.scan");
  if (reserved <= 0) return null;
  return (
    <span
      className={cn(
        "text-muted-foreground text-xs whitespace-normal",
        className,
      )}
    >
      {t("reservedShort", { reserved })}
    </span>
  );
}

/** Big figure of a tile: rounded once it gets long, exact on hover. */
export function CompactNumber({ value }: { value: number }) {
  const format = useFormatter();
  const exact = format.number(value);
  if (Math.abs(value) < 1_000) return exact;
  return (
    <span title={exact}>
      {format.number(value, { notation: "compact", maximumFractionDigits: 1 })}
    </span>
  );
}

const TYPE_STYLES: Record<BookingType, string> = {
  WITHDRAWAL: "bg-red-500/10 text-red-700 dark:text-red-400",
  RECEIPT: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  RETURN: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400",
  TRANSFER_OUT: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  TRANSFER_IN: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  INITIAL: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  ADJUSTMENT: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  REVERSAL: "bg-muted text-muted-foreground",
};

export function BookingTypeBadge({ type }: { type: BookingType }) {
  const t = useTranslations("common.bookingTypes");
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        TYPE_STYLES[type],
      )}
    >
      {t(type)}
    </span>
  );
}

/** Small status pill, e.g. "below minimum" or "ordered". */
export function StatusPill({
  tone,
  children,
}: {
  tone: "warning" | "danger" | "info" | "muted";
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap",
        tone === "warning" &&
          "bg-amber-500/15 text-amber-700 dark:text-amber-400",
        tone === "danger" && "bg-destructive/10 text-destructive",
        tone === "info" && "bg-sky-500/10 text-sky-700 dark:text-sky-400",
        tone === "muted" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}
