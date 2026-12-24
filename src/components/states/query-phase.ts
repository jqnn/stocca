/** The parts of a React Query result the states depend on. */
export type QueryLike<T> = {
  data: T | undefined;
  error: unknown;
  fetchStatus: "fetching" | "paused" | "idle";
  isPlaceholderData?: boolean;
  refetch: () => unknown;
};

export type QueryPhase = "loading" | "offline" | "error" | "empty" | "loaded";

/**
 * Which of the five versions of a box to show. "Empty" is only ever reported
 * for an answer of the server: no data yet means loading, and a failed
 * request is an error, never an empty list.
 */
export function queryPhase<T>(
  query: QueryLike<T>,
  isEmpty: (data: T) => boolean = () => false,
): QueryPhase {
  if (query.data === undefined) {
    if (query.error) return "error";
    // React Query waits for the connection instead of failing
    return query.fetchStatus === "paused" ? "offline" : "loading";
  }
  return isEmpty(query.data) ? "empty" : "loaded";
}
