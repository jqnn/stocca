import { cn } from "~/lib/utils";

/**
 * Keeps the space of something that is loading. The bar itself only fades in
 * after half a second, so quick answers never flicker.
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("bg-muted animate-skeleton rounded-md", className)}
      {...props}
    />
  );
}

export { Skeleton };
