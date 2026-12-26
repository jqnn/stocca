"use client";

import * as React from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  IconCalendarStats,
  IconChevronDown,
  IconDownload,
} from "@tabler/icons-react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { localDate, localDay } from "~/lib/local-day";

const exportUrl = (params: Record<string, string>) =>
  `/api/export/stock?${new URLSearchParams(params).toString()}`;

/** CSV of the stock as listed, or as it was on a past day. */
export function ExportMenu({
  scope,
  filter,
}: {
  /** Warehouse, category and search; they apply to both exports. */
  scope: Record<string, string>;
  /** Only for the current stock: minimums have no history. */
  filter: string;
}) {
  const t = useTranslations("inventory.stock");
  const [dialogOpen, setDialogOpen] = React.useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <IconDownload aria-hidden="true" />
            {t("export")}
            <IconChevronDown aria-hidden="true" className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem asChild>
            <a href={exportUrl({ ...scope, filter })} download>
              <IconDownload aria-hidden="true" />
              {t("exportNow")}
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialogOpen(true)}>
            <IconCalendarStats aria-hidden="true" />
            {t("exportAt")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialogOpen && <DayDialog scope={scope} setOpen={setDialogOpen} />}
    </>
  );
}

function DayDialog({
  scope,
  setOpen,
}: {
  scope: Record<string, string>;
  setOpen: (open: boolean) => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const now = new Date();
  const today = localDate(now);
  // what auditors and month-end reports ask for
  const suggestions = [
    localDate(new Date(now.getFullYear() - 1, 11, 31)),
    localDate(new Date(now.getFullYear(), now.getMonth(), 0)),
  ].filter((day, index, all) => all.indexOf(day) === index);
  const [date, setDate] = React.useState(suggestions[0]!);
  const inputId = React.useId();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;

  return (
    <Dialog open onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{t("inventory.stock.exportAtTitle")}</DialogTitle>
          <DialogDescription>
            {t("inventory.stock.exportAtDescription")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="grid gap-1.5">
            <Label htmlFor={inputId}>{t("inventory.stock.day")}</Label>
            <Input
              id={inputId}
              type="date"
              max={today}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              aria-invalid={!valid}
              className="w-44"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((day) => (
              <Button
                key={day}
                variant={day === date ? "secondary" : "outline"}
                size="sm"
                aria-pressed={day === date}
                onClick={() => setDate(day)}
              >
                {format.dateTime(localDay(day), { dateStyle: "medium" })}
              </Button>
            ))}
          </div>
          <p className="text-muted-foreground text-xs">
            {t("inventory.stock.exportAtHint")}
          </p>
        </div>
        <DialogFooter>
          {valid ? (
            <Button asChild>
              <a
                href={exportUrl({ ...scope, date })}
                download
                onClick={() => setOpen(false)}
              >
                <IconDownload aria-hidden="true" />
                {t("inventory.stock.export")}
              </a>
            </Button>
          ) : (
            <Button disabled>
              <IconDownload aria-hidden="true" />
              {t("inventory.stock.export")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
