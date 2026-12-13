"use client";

import * as React from "react";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { hasWarehouseRole } from "~/lib/warehouse-roles";

export type WarehouseOption = RouterOutputs["warehouse"]["list"][number];

/**
 * The warehouse the user works in (scan view, dashboard). Remembered per
 * user; falls back to the first warehouse they may book in.
 */
export function useActiveWarehouse() {
  const utils = api.useUtils();
  const profile = api.profile.get.useQuery();
  const warehouses = api.warehouse.list.useQuery({});
  const mutation = api.profile.setActiveWarehouse.useMutation({
    onMutate: ({ warehouseId }) => {
      utils.profile.get.setData(undefined, (old) =>
        old ? { ...old, activeWarehouseId: warehouseId } : old,
      );
    },
    onError: () => void utils.profile.get.invalidate(),
  });

  const list = React.useMemo(() => warehouses.data ?? [], [warehouses.data]);
  const active =
    list.find(
      (warehouse) => warehouse.id === profile.data?.activeWarehouseId,
    ) ??
    list.find((warehouse) =>
      hasWarehouseRole(warehouse.role, WarehouseRole.STAFF),
    ) ??
    list[0] ??
    null;

  const { mutate } = mutation;
  const setActive = React.useCallback(
    (warehouseId: number) => mutate({ warehouseId }),
    [mutate],
  );

  return {
    warehouses: list,
    active,
    setActive,
    loading: profile.isPending || warehouses.isPending,
  };
}
