"use client";

import { IconBuildingWarehouse } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { cn } from "~/lib/utils";

/** Compact warehouse switcher. `all` adds an "All warehouses" entry. */
export function WarehouseSelect({
  warehouses,
  value,
  onChange,
  all = false,
  className,
  size = "default",
}: {
  warehouses: readonly { id: number; name: string }[];
  value: number | null;
  onChange: (warehouseId: number | null) => void;
  all?: boolean;
  className?: string;
  size?: "sm" | "default";
}) {
  const t = useTranslations("inventory");
  return (
    <Select
      // without an "all" entry nothing chosen shows the placeholder
      value={value === null ? (all ? "all" : "") : String(value)}
      onValueChange={(next) => onChange(next === "all" ? null : Number(next))}
    >
      <SelectTrigger
        size={size}
        className={cn("w-full sm:w-60", className)}
        aria-label={t("warehouse")}
      >
        <IconBuildingWarehouse
          aria-hidden="true"
          className="text-muted-foreground"
        />
        <SelectValue placeholder={t("chooseWarehouse")} />
      </SelectTrigger>
      <SelectContent>
        {all && <SelectItem value="all">{t("allWarehouses")}</SelectItem>}
        {warehouses.map((warehouse) => (
          <SelectItem key={warehouse.id} value={String(warehouse.id)}>
            {warehouse.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
