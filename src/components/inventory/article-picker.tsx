"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { IconSearch } from "@tabler/icons-react";
import type { Unit } from "@prisma/client";
import { api } from "~/trpc/react";
import { Input } from "~/components/ui/input";
import { MatchedDevice } from "~/components/inventory/matched-device";
import { useDebounced } from "~/hooks/use-debounced";
import { cn } from "~/lib/utils";

export type PickedArticle = {
  id: number;
  code: string;
  name: string;
  unit: Unit;
};

/** Shown suggestions at most. */
const MAX_RESULTS = 10;

/**
 * Searches the active articles by name, barcode, manufacturer or the devices
 * they fit and hands the chosen one to `onPick`. The input clears afterwards,
 * ready for the next article.
 */
export function ArticlePicker({
  onPick,
  className,
  label,
}: {
  onPick: (article: PickedArticle) => void;
  className?: string;
  label?: string;
}) {
  const t = useTranslations("inventory.picker");
  const baseId = React.useId();
  const [search, setSearch] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const query = useDebounced(search.trim());

  const tErrors = useTranslations("errors");
  const list = api.article.page.useQuery(
    { search: query, limit: MAX_RESULTS },
    { enabled: query.length >= 2, placeholderData: (previous) => previous },
  );
  const results = query.length >= 2 ? (list.data?.rows ?? []) : [];
  const expanded = open && results.length > 0;

  // says why there are no suggestions instead of just showing none
  const message =
    !open || query.length < 2 || search.trim() !== query
      ? null
      : list.error
        ? tErrors("load.articles")
        : list.data?.rows.length === 0 && !list.isPlaceholderData
          ? t("empty", { query })
          : null;

  const pick = (article: PickedArticle) => {
    onPick(article);
    setSearch("");
    setOpen(false);
    setActive(0);
  };

  return (
    <div className={cn("relative w-full", className)}>
      <IconSearch
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <Input
        role="combobox"
        aria-label={label ?? t("placeholder")}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={`${baseId}-list`}
        aria-activedescendant={
          expanded ? `${baseId}-option-${active}` : undefined
        }
        autoComplete="off"
        value={search}
        placeholder={label ?? t("placeholder")}
        className="pl-9"
        onChange={(event) => {
          setSearch(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (!expanded) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive(
              (index) => (index + step + results.length) % results.length,
            );
          } else if (event.key === "Enter") {
            event.preventDefault();
            const article = results[active];
            if (article) pick(article);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      <ul
        id={`${baseId}-list`}
        role="listbox"
        hidden={!expanded}
        className="bg-popover text-popover-foreground absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border shadow"
      >
        {results.map((article, index) => (
          <li
            key={article.id}
            id={`${baseId}-option-${index}`}
            role="option"
            aria-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => pick(article)}
            className={cn(
              "flex cursor-pointer items-center gap-2 px-3 py-2 text-sm",
              index === active && "bg-secondary",
            )}
          >
            <span className="min-w-0 flex-1 truncate">
              {article.name}
              <MatchedDevice article={article} search={query} />
            </span>
            <span className="text-muted-foreground font-mono text-[11px]">
              {article.code}
            </span>
          </li>
        ))}
      </ul>
      {message && (
        <p
          role="status"
          className="bg-popover text-muted-foreground absolute z-20 mt-1 w-full rounded-lg border px-3 py-2 text-sm wrap-anywhere shadow"
        >
          {message}
        </p>
      )}
    </div>
  );
}
