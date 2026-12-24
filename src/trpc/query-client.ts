import { QueryClient } from "@tanstack/react-query";
import SuperJSON from "superjson";
import { isRetryableError } from "~/lib/load-error";

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // With SSR, we want a staleTime above 0 so data prefetched on the
        // server and hydrated via <HydrateClient> is not refetched right away
        // on mount. Mutations invalidate the queries they affect, so cached
        // data can stay fresh a little longer.
        staleTime: 30 * 1000,
        refetchOnWindowFocus: false,
        // Up to 2 retries in the browser, none on the server. Missing rights,
        // a missing entry or the rate limit do not go away by asking again.
        retry: (failureCount, error) =>
          typeof window !== "undefined" &&
          failureCount < 2 &&
          isRetryableError(error),
      },
      // Only finished queries are handed to the browser, so pages must `await`
      // their prefetches. Streaming a pending one would leave skeletons in the
      // HTML while the browser already has the data: a hydration mismatch.
      dehydrate: {
        serializeData: SuperJSON.serialize,
      },
      hydrate: {
        deserializeData: SuperJSON.deserialize,
      },
    },
  });
