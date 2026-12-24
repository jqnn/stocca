"use client";

import type { ReactNode } from "react";
import { DataView } from "~/components/states/data-view";
import { type QueryLike, queryPhase } from "~/components/states/query-phase";
import { DetailSkeleton } from "~/components/states/skeletons";
import { BackLink } from "~/components/ui/site-header";

/** A detail page while its entry loads, could not be loaded or is there. */
export function DetailView<T>({
  query,
  back,
  errorTitle,
  aside,
  children,
}: {
  query: QueryLike<T>;
  /** The list this entry belongs to; reachable in every state. */
  back: { href: string; label: string };
  errorTitle: string;
  /** The page has a column of facts on the left. */
  aside?: boolean;
  children: (data: T) => ReactNode;
}) {
  const phase = queryPhase(query);
  return (
    <>
      {(phase === "error" || phase === "offline") && <BackLink {...back} />}
      <DataView
        query={query}
        errorTitle={errorTitle}
        skeleton={<DetailSkeleton back={back} aside={aside} />}
      >
        {children}
      </DataView>
    </>
  );
}
