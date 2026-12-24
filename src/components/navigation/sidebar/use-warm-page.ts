import * as React from "react";
import { FIRST_ARTICLES, FIRST_BOOKINGS, FIRST_STOCK } from "~/lib/first-pages";
import { api } from "~/trpc/react";

/**
 * Pages with long lists. Their own markup is static, so the browser fetches
 * it ahead of time; `useWarmPage` does the same for their data.
 */
export const LIST_PAGES: ReadonlySet<string> = new Set([
  "/dashboard/articles",
  "/dashboard/stock",
  "/dashboard/bookings",
  "/dashboard/reorder",
]);

/**
 * Loads the first rows of a list page before it is opened, e.g. while the
 * pointer is on its link. Data that is still fresh is not loaded again.
 */
export function useWarmPage() {
  const utils = api.useUtils();

  return React.useCallback(
    (url: string) => {
      // failures are ignored: the page itself loads again and reports them
      switch (url) {
        case "/dashboard/articles":
          void utils.article.page.prefetchInfinite(FIRST_ARTICLES);
          void utils.category.list.prefetch();
          break;
        case "/dashboard/stock":
          void utils.stock.page.prefetchInfinite(FIRST_STOCK);
          void utils.warehouse.list.prefetch({});
          void utils.category.list.prefetch();
          break;
        case "/dashboard/bookings":
          void utils.booking.journal.prefetchInfinite(FIRST_BOOKINGS);
          void utils.warehouse.list.prefetch({ includeArchived: true });
          break;
        case "/dashboard/reorder": {
          const warehouseId = utils.profile.get.getData()?.activeWarehouseId;
          void utils.warehouse.list.prefetch({});
          if (warehouseId) {
            void utils.stock.reorderList.prefetch({ warehouseId });
          }
          break;
        }
      }
    },
    [utils],
  );
}
