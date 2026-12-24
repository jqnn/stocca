"use client";

import type { ReactNode } from "react";
import { ErrorState, StaleNotice } from "~/components/states/error-state";
import { type QueryLike, queryPhase } from "~/components/states/query-phase";
import { cn } from "~/lib/utils";

/**
 * A box that loads data, in all its versions: skeleton, error, empty and
 * loaded. Wrap only the box itself; titles, filters and other boxes stay on
 * screen whatever happens to this request.
 */
export function DataView<T>({
  query,
  errorTitle,
  skeleton,
  isEmpty,
  empty,
  errorClassName,
  children,
}: {
  query: QueryLike<T>;
  /** What failed, in plain words: "The articles could not be loaded". */
  errorTitle: string;
  /** Same shape and height as the loaded content. */
  skeleton: ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  errorClassName?: string;
  children: (data: T) => ReactNode;
}) {
  const phase = queryPhase(query, isEmpty);
  const retry = () => void query.refetch();

  if (phase === "loading") return skeleton;
  if (phase === "error" || phase === "offline") {
    return (
      <ErrorState
        title={errorTitle}
        error={query.error}
        kind={phase === "offline" ? "offline" : undefined}
        onRetry={retry}
        className={errorClassName}
      />
    );
  }

  const data = query.data as T;
  const offline = query.fetchStatus === "paused";
  const outdated = query.isPlaceholderData === true;
  return (
    <>
      {(offline || Boolean(query.error)) && (
        <StaleNotice error={query.error} offline={offline} onRetry={retry} />
      )}
      {/* The answer to the previous filter stays, faded and not clickable,
          until the new one is here; quick answers never get to fade. */}
      <div
        inert={outdated}
        aria-busy={outdated || undefined}
        className={cn(
          "min-w-0 transition-opacity",
          outdated && "opacity-50 delay-200",
        )}
      >
        {phase === "empty" ? empty : children(data)}
      </div>
    </>
  );
}
