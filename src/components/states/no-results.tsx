"use client";

import { useTranslations } from "next-intl";
import { IconSearchOff, IconX } from "@tabler/icons-react";
import { Button } from "~/components/ui/button";
import { EmptyState } from "~/components/ui/empty-state";

/**
 * A search or filter matched nothing: repeats what was searched for and
 * offers to clear it. Not for lists that are empty anyway.
 */
export function NoResults({
  query,
  onClear,
}: {
  /** The search text; empty when only filters are set. */
  query: string;
  onClear: () => void;
}) {
  const t = useTranslations("components.list.noMatches");
  return (
    <EmptyState
      icon={<IconSearchOff />}
      title={query ? t("title", { query }) : t("filterTitle")}
      description={t(query ? "description" : "filterDescription")}
      action={
        <Button type="button" variant="outline" onClick={onClear}>
          <IconX aria-hidden="true" />
          {t(query ? "clear" : "clearFilter")}
        </Button>
      }
    />
  );
}
