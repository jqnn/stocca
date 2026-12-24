"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { showInventoryError } from "~/components/inventory/errors";
import type { QueryLike } from "~/components/states/query-phase";
import { hasWarehouseRole } from "~/lib/warehouse-roles";

export type WarehouseOption = RouterOutputs["warehouse"]["list"][number];

/**
 * The warehouse the user works in (scan view, dashboard). Remembered per
 * user; falls back to the first warehouse they may book in.
 */
export function useActiveWarehouse() {
  const t = useTranslations();
  const utils = api.useUtils();
  const profile = api.profile.get.useQuery();
  const warehouses = api.warehouse.list.useQuery({});
  const mutation = api.profile.setActiveWarehouse.useMutation({
    onMutate: ({ warehouseId }) => {
      utils.profile.get.setData(undefined, (old) =>
        old ? { ...old, activeWarehouseId: warehouseId } : old,
      );
    },
    onError: (error) => {
      showInventoryError(t, error);
      void utils.profile.get.invalidate();
    },
  });

  const list = React.useMemo(() => warehouses.data ?? [], [warehouses.data]);
  // Until the profile is here the choice is unknown; guessing would load the
  // data of another warehouse first.
  const active = profile.isPending
    ? null
    : (list.find(
        (warehouse) => warehouse.id === profile.data?.activeWarehouseId,
      ) ??
      list.find((warehouse) =>
        hasWarehouseRole(warehouse.role, WarehouseRole.STAFF),
      ) ??
      list[0] ??
      null);

  const { mutate } = mutation;
  const setActive = React.useCallback(
    (warehouseId: number) => mutate({ warehouseId }),
    [mutate],
  );

  /**
   * State of a box about `warehouseId`: that of its own query, or before the
   * warehouse is known that of whatever it is waiting for.
   */
  const waiting = warehouses.data ? profile : warehouses;
  const boxQuery = <T>(
    query: QueryLike<T>,
    warehouseId: number | null,
  ): QueryLike<T> =>
    warehouseId !== null
      ? query
      : {
          data: undefined,
          error: waiting.error,
          fetchStatus: waiting.fetchStatus,
          refetch: waiting.refetch,
        };

  return {
    warehouses: list,
    active,
    setActive,
    loading: profile.isPending || warehouses.isPending,
    /** The warehouse list itself, to show its loading and error state. */
    query: warehouses,
    boxQuery,
    /** The server said there are none (not: they failed to load). */
    none: warehouses.data?.length === 0,
  };
}
