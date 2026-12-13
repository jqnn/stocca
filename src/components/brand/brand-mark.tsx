import { cn } from "~/lib/utils";

/**
 * The stocca mark: a rounded tile carrying a stack of three crates. Inherits
 * its colour from `currentColor`; the crates use the primary foreground so
 * they stay legible in both themes.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={cn("text-primary size-6 shrink-0", className)}
    >
      <rect x="2.5" y="2.5" width="27" height="27" rx="6" fill="currentColor" />
      <g className="fill-primary-foreground">
        <rect x="8" y="17" width="7" height="7" rx="1.25" />
        <rect x="17" y="17" width="7" height="7" rx="1.25" />
        <rect x="12.5" y="8" width="7" height="7" rx="1.25" />
      </g>
    </svg>
  );
}

/** Mark plus word mark, used in the sidebar and on the sign-in page. */
export function BrandLogo({
  className,
  markClassName,
}: {
  className?: string;
  markClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <BrandMark className={markClassName} />
      <span className="font-display text-lg leading-none font-semibold tracking-tight">
        stocca
      </span>
    </span>
  );
}
