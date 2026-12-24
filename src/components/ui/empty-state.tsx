import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

/**
 * Placeholder for an empty list: a short headline, one sentence on what goes
 * here and one button that does exactly that. Use `NoResults` when a search
 * or filter is the reason, and `tone="success"` when empty is good news.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  tone = "neutral",
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  tone?: "neutral" | "success";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-14 text-center",
        className,
      )}
    >
      {icon && (
        <div
          aria-hidden="true"
          className={cn(
            "mb-2 grid size-11 place-items-center rounded-full [&_svg]:size-5",
            tone === "success"
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
              : "bg-muted text-muted-foreground",
          )}
        >
          {icon}
        </div>
      )}
      <p className="font-display max-w-full text-base font-semibold wrap-anywhere">
        {title}
      </p>
      {description && (
        <p className="text-muted-foreground max-w-sm text-sm text-balance">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
