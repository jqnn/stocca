import * as React from "react";
import { LIST_PAGE_SIZE } from "~/lib/validators/limits";

/**
 * Renders a long list that is already loaded in steps: `visible` are the
 * rows to show, `more` is the `query` of a `LoadMore` button.
 */
export function useShowMore<T>(rows: T[], step = LIST_PAGE_SIZE) {
  const [count, setCount] = React.useState(step);
  return {
    visible: rows.length > count ? rows.slice(0, count) : rows,
    more: {
      hasNextPage: rows.length > count,
      isFetchingNextPage: false,
      isFetchNextPageError: false,
      fetchNextPage: () => setCount((current) => current + step),
    },
  };
}
