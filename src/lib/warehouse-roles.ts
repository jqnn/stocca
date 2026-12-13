import type { WarehouseRole } from "@prisma/client";

/** Client-safe ranking of warehouse roles (READER < STAFF < MANAGER). */
const WAREHOUSE_ROLE_RANK: Record<WarehouseRole, number> = {
  READER: 0,
  STAFF: 1,
  MANAGER: 2,
};

export function hasWarehouseRole(role: WarehouseRole, minRole: WarehouseRole) {
  return WAREHOUSE_ROLE_RANK[role] >= WAREHOUSE_ROLE_RANK[minRole];
}
