"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { IconPrinter } from "@tabler/icons-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Button } from "~/components/ui/button";
import { SegmentedControl } from "~/components/ui/segmented-control";
import { api } from "~/trpc/react";
import type { LabelFormat } from "~/lib/validators";
import { showInventoryError } from "~/components/inventory/errors";
import { cn } from "~/lib/utils";
import { labelUrl } from "~/components/inventory/labels";

/**
 * Chooses the label format (A4 sheet or single label) and, for sheets, the
 * first free position, then opens the PDF and marks the labels as printed.
 */
export function LabelDialog({
  open,
  setOpen,
  articleIds,
  kitIds = [],
  onPrinted,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  articleIds: number[];
  /** Kit labels, printed after the article labels. */
  kitIds?: number[];
  onPrinted?: () => void;
}) {
  const t = useTranslations("inventory.labels");
  const tAll = useTranslations();
  const layout = api.article.labelLayout.useQuery(undefined, {
    enabled: open,
  });
  const mark = api.article.markLabelsPrinted.useMutation({
    onSuccess: () => onPrinted?.(),
    onError: (error) => showInventoryError(tAll, error),
  });
  const [format, setFormat] = React.useState<LabelFormat>("sheet");
  const [start, setStart] = React.useState(1);

  const columns = layout.data?.columns ?? 3;
  const rows = layout.data?.rows ?? 8;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>
            {t("description", { count: articleIds.length + kitIds.length })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-2">
          <SegmentedControl
            label={t("format")}
            value={format}
            onValueChange={setFormat}
            options={[
              { value: "sheet", label: t("sheet") },
              { value: "single", label: t("single") },
            ]}
            className="self-start"
          />
          {format === "sheet" ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">{t("start")}</p>
              <p className="text-muted-foreground text-xs">{t("startHint")}</p>
              <div
                role="radiogroup"
                aria-label={t("start")}
                className="grid w-fit gap-1 rounded-md border bg-white p-2 dark:bg-zinc-100"
                style={{ gridTemplateColumns: `repeat(${columns}, 2.5rem)` }}
              >
                {Array.from({ length: columns * rows }, (_, index) => {
                  const position = index + 1;
                  return (
                    <button
                      key={position}
                      type="button"
                      role="radio"
                      aria-checked={position === start}
                      aria-label={String(position)}
                      onClick={() => setStart(position)}
                      className={cn(
                        "focus-visible:ring-ring/50 h-5 rounded-sm border text-[10px] tabular-nums outline-none focus-visible:ring-[3px]",
                        position < start
                          ? "border-dashed border-zinc-300 text-zinc-300"
                          : position === start
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-zinc-300 text-zinc-500",
                      )}
                    >
                      {position}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">{t("singleHint")}</p>
          )}
        </div>

        <DialogFooter>
          <Button
            onClick={() => {
              window.open(
                labelUrl(
                  articleIds,
                  format,
                  format === "sheet" ? start : 1,
                  kitIds,
                ),
                "_blank",
                "noopener",
              );
              if (articleIds.length > 0) mark.mutate({ ids: articleIds });
              else onPrinted?.();
              setOpen(false);
            }}
          >
            <IconPrinter aria-hidden="true" />
            {t("open")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
