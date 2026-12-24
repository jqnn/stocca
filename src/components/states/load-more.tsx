"use client";

import { useTranslations } from "next-intl";
import { IconAlertTriangle } from "@tabler/icons-react";
import { Button } from "~/components/ui/button";

/** Loads the next page of a list; if that fails, the list above stays. */
export function LoadMore({
  query,
  label,
}: {
  query: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => unknown;
  };
  label: string;
}) {
  const t = useTranslations("errors");
  if (!query.hasNextPage) return null;
  const failed = query.isFetchNextPageError && !query.isFetchingNextPage;

  return (
    <div className="flex flex-col items-center gap-2">
      {failed && (
        <p
          role="alert"
          className="text-destructive flex items-center gap-1.5 text-sm"
        >
          <IconAlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          {t("load.more")}
        </p>
      )}
      <Button
        variant="outline"
        loading={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      >
        {failed ? t("retry") : label}
      </Button>
    </div>
  );
}
