"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { PageHeader } from "~/components/ui/site-header";
import { Skeleton } from "~/components/ui/skeleton";
import { cn } from "~/lib/utils";

/** Bar inside a box of one text line, so a row gets its real height. */
export function TextSkeleton({
  className,
  size = "sm",
}: {
  /** Width of the bar, e.g. `w-40`. */
  className?: string;
  size?: "xs" | "sm";
}) {
  return (
    <div className={cn("flex items-center", size === "xs" ? "h-4" : "h-5")}>
      <Skeleton
        className={cn("max-w-full", size === "xs" ? "h-2.5" : "h-3", className)}
      />
    </div>
  );
}

function LoadingLabel() {
  const t = useTranslations("common");
  return (
    <span role="status" className="sr-only">
      {t("loading")}
    </span>
  );
}

export type SkeletonCell = null | {
  /** Width of the bar, e.g. `w-40`. */
  width: string;
  /** Width of a second, smaller line. */
  sub?: string;
  shape?: "text" | "pill" | "button" | "icon" | "checkbox";
  align?: "right";
};

function CellSkeleton({ cell }: { cell: SkeletonCell }) {
  if (!cell) return null;
  const { shape = "text", width, sub, align } = cell;
  return (
    <div className={cn("flex flex-col", align === "right" && "items-end")}>
      {shape === "text" ? (
        <TextSkeleton className={width} />
      ) : (
        <Skeleton
          className={cn(
            width,
            shape === "pill" && "h-5 rounded-full",
            shape === "button" && "h-8",
            shape === "icon" && "h-9",
            shape === "checkbox" && "h-4 rounded-sm",
          )}
        />
      )}
      {sub && <TextSkeleton size="xs" className={sub} />}
    </div>
  );
}

/**
 * A table whose rows are still loading: the real header (it is already
 * known) above rows with the height and columns of the real ones.
 */
export function TableSkeleton({
  head,
  cells,
  rows = 5,
}: {
  /** The `<TableRow>` of the loaded table's header. */
  head: ReactNode;
  cells: readonly SkeletonCell[];
  rows?: number;
}) {
  return (
    <div className="overflow-hidden rounded-lg border" aria-busy="true">
      <LoadingLabel />
      <Table>
        <TableHeader inert>{head}</TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, row) => (
            <TableRow key={row} className="hover:bg-transparent">
              {cells.map((cell, index) => (
                <TableCell key={index}>
                  <CellSkeleton cell={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Rows of a `divide-y` list. Give it the padding of the real rows. */
export function RowsSkeleton({
  rows = 4,
  rowClassName = "px-4 py-2.5",
  leading,
  sub = false,
  trailing = "w-16",
}: {
  rows?: number;
  rowClassName?: string;
  /** Size of an icon or avatar in front, e.g. `size-10 rounded-lg`. */
  leading?: string;
  /** Whether the real rows have a second line. */
  sub?: boolean | "xs" | "sm";
  /** Width of the text at the end, or null for none. */
  trailing?: string | null;
}) {
  return (
    <div className="divide-y rounded-lg border" aria-busy="true">
      <LoadingLabel />
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className={cn("flex items-center gap-3", rowClassName)}
        >
          {leading && <Skeleton className={cn("shrink-0", leading)} />}
          <div className="min-w-0 flex-1">
            <TextSkeleton className="w-44" />
            {sub && (
              <TextSkeleton
                size={sub === "sm" ? "sm" : "xs"}
                className="w-28"
              />
            )}
          </div>
          {trailing && <TextSkeleton className={trailing} />}
        </div>
      ))}
    </div>
  );
}

/** A detail page before its entry is known; the way back already works. */
export function DetailSkeleton({
  back,
  aside = false,
}: {
  back: { href: string; label: string };
  /** The page has a column of facts on the left. */
  aside?: boolean;
}) {
  const content = (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex h-7 items-center">
        <Skeleton className="h-4 w-40" />
      </div>
      <RowsSkeleton rows={5} rowClassName="h-12 px-3" />
    </div>
  );
  return (
    <div aria-busy="true">
      <PageHeader
        back={back}
        title={
          <span className="flex h-8 items-center">
            <Skeleton className="h-6 w-64 max-w-full" />
          </span>
        }
        description={<TextSkeleton className="w-80" />}
      />
      {aside ? (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <div className="flex flex-col gap-3">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index}>
                <TextSkeleton size="xs" className="w-20" />
                <TextSkeleton className="w-36" />
              </div>
            ))}
          </div>
          {content}
        </div>
      ) : (
        content
      )}
    </div>
  );
}
