"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { IconBuildingWarehouse } from "@tabler/icons-react";
import { api } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { EmptyState } from "~/components/ui/empty-state";

/** Shown instead of anything that needs a warehouse while there is none. */
export function NoWarehouses() {
  const t = useTranslations("inventory");
  const { data: canCreate } = api.warehouse.canCreate.useQuery();

  return (
    <EmptyState
      icon={<IconBuildingWarehouse />}
      title={t("noWarehouses")}
      description={t(
        canCreate === false ? "noWarehousesAsk" : "noWarehousesHint",
      )}
      action={
        canCreate && (
          <Button asChild>
            <Link href="/dashboard/warehouses?new=1">
              {t("warehouses.new")}
            </Link>
          </Button>
        )
      }
    />
  );
}
