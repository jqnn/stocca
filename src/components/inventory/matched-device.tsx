"use client";

import { useTranslations } from "next-intl";
import { matchedDevice } from "~/lib/article-search";

/** "Fits <device>", if that is why the search found the article. */
export function MatchedDevice({
  article,
  search,
}: {
  article: Parameters<typeof matchedDevice>[0];
  search: string;
}) {
  const t = useTranslations("inventory.articles");
  const device = matchedDevice(article, search);
  if (device === null) return null;
  return (
    <span className="text-muted-foreground block truncate text-xs font-normal">
      {t("fits", { device })}
    </span>
  );
}
