"use client";

import * as React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import {
  IconArrowBackUp,
  IconHistory,
  IconTicket,
  IconUser,
} from "@tabler/icons-react";
import { api, type RouterOutputs } from "~/trpc/react";
import type { JournalInput } from "~/lib/validators";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import {
  BookingTypeBadge,
  Quantity,
  StatusPill,
} from "~/components/inventory/format";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { LoadMore } from "~/components/states/load-more";
import { cn } from "~/lib/utils";

type Entry = RouterOutputs["booking"]["journal"]["entries"][number];

/** Booking journal with paging and reversal, filtered by `filter`. */
export function JournalList({
  filter,
  showArticle = true,
  showWarehouse = true,
  pageSize = 50,
  empty,
  onChanged,
}: {
  filter: Omit<JournalInput, "cursor" | "limit">;
  showArticle?: boolean;
  showWarehouse?: boolean;
  pageSize?: number;
  /** Shown when nothing matches `filter`; defaults to "no bookings yet". */
  empty?: React.ReactNode;
  /** Called after a reversal, e.g. to reload the stock. */
  onChanged?: () => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const utils = api.useUtils();
  const [reverseEntry, setReverseEntry] = React.useState<Entry | null>(null);
  const [comment, setComment] = React.useState("");
  const reverse = api.booking.reverse.useMutation();

  const journal = api.booking.journal.useInfiniteQuery(
    { ...filter, limit: pageSize },
    {
      getNextPageParam: (page) => page.nextCursor,
      placeholderData: (previous) => previous,
    },
  );
  const { isFetchNextPageError } = journal;
  const entries = journal.data?.pages.flatMap((page) => page.entries) ?? [];

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("inventory.journal.when")}</TableHead>
      <TableHead>{t("common.type")}</TableHead>
      {showArticle && <TableHead>{t("inventory.journal.article")}</TableHead>}
      {showWarehouse && <TableHead>{t("inventory.warehouse")}</TableHead>}
      <TableHead className="text-right">
        {t("inventory.journal.quantity")}
      </TableHead>
      <TableHead className="text-right">
        {t("inventory.journal.stockAfter")}
      </TableHead>
      <TableHead>{t("common.user")}</TableHead>
      {/* takes the space left over and truncates, so the actions stay visible */}
      <TableHead className="w-full">{t("inventory.journal.details")}</TableHead>
      <TableHead>
        <span className="sr-only">{t("common.table.actions")}</span>
      </TableHead>
    </TableRow>
  );

  return (
    <DataView
      // a failed "load more" is reported next to its button
      query={{ ...journal, error: isFetchNextPageError ? null : journal.error }}
      errorTitle={t("errors.load.journal")}
      skeleton={
        <TableSkeleton
          rows={3}
          head={head}
          cells={[
            { width: "w-24" },
            { shape: "pill", width: "w-20" },
            ...(showArticle ? [{ width: "w-40" }] : []),
            ...(showWarehouse ? [{ width: "w-24" }] : []),
            { width: "w-8", align: "right" },
            { width: "w-8", align: "right" },
            { width: "w-24" },
            { width: "w-32" },
            { shape: "icon", width: "w-9", align: "right" },
          ]}
        />
      }
      isEmpty={() => entries.length === 0}
      empty={
        empty ?? (
          <EmptyState
            icon={<IconHistory />}
            title={t("inventory.journal.empty")}
          />
        )
      }
    >
      {() => (
        <div className="flex flex-col gap-3">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>{head}</TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow
                    key={entry.id}
                    className={cn(entry.reversedBy && "text-muted-foreground")}
                  >
                    <TableCell className="text-xs tabular-nums">
                      {format.dateTime(entry.createdAt, {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <BookingTypeBadge type={entry.type} />
                        {entry.reversedBy && (
                          <StatusPill tone="muted">
                            {t("inventory.journal.reversed")}
                          </StatusPill>
                        )}
                      </div>
                    </TableCell>
                    {showArticle && (
                      <TableCell
                        className="max-w-64 truncate"
                        title={entry.article.name}
                      >
                        <Link
                          href={`/dashboard/articles/${entry.article.id}`}
                          className="hover:underline"
                        >
                          {entry.article.name}
                        </Link>
                        <span className="text-muted-foreground ml-1.5 font-mono text-[11px]">
                          {entry.article.code}
                        </span>
                      </TableCell>
                    )}
                    {showWarehouse && (
                      <TableCell
                        className="max-w-40 truncate"
                        title={entry.warehouse.name}
                      >
                        {entry.warehouse.name}
                      </TableCell>
                    )}
                    <TableCell className="text-right">
                      <Quantity value={entry.quantity} signed />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {format.number(entry.stockAfter)}
                    </TableCell>
                    <TableCell className="text-muted-foreground max-w-40 truncate">
                      {entry.user?.displayName ??
                        entry.user?.userName ??
                        t("common.unknown")}
                    </TableCell>
                    <TableCell className="text-muted-foreground w-full max-w-0">
                      <BookingDetails entry={entry} />
                    </TableCell>
                    <TableCell className="text-right">
                      {entry.canReverse && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t("inventory.journal.reverse")}
                          title={t("inventory.journal.reverse")}
                          onClick={() => {
                            setComment("");
                            setReverseEntry(entry);
                          }}
                        >
                          <IconArrowBackUp />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <LoadMore query={journal} label={t("inventory.journal.loadMore")} />

          {reverseEntry && (
            <ConfirmDialog
              open
              setOpen={(open) => !open && setReverseEntry(null)}
              title={t("inventory.journal.reverseTitle")}
              description={t(
                reverseEntry.transferId
                  ? "inventory.journal.reverseTransfer"
                  : "inventory.journal.reverseDescription",
                {
                  quantity: reverseEntry.quantity,
                  name: reverseEntry.article.name,
                },
              )}
              confirmLabel={t("inventory.journal.reverse")}
              onConfirm={async () => {
                await reverse.mutateAsync({
                  id: reverseEntry.id,
                  comment: comment || null,
                });
                await utils.booking.journal.invalidate();
                void utils.booking.summary.invalidate();
                onChanged?.();
              }}
            >
              <Input
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                maxLength={1000}
                placeholder={t("inventory.scan.comment")}
                aria-label={t("inventory.scan.comment")}
              />
            </ConfirmDialog>
          )}
        </div>
      )}
    </DataView>
  );
}

/** Recipient, ticket and comment of a booking, on one truncated line. */
function BookingDetails({ entry }: { entry: Entry }) {
  const recipient = entry.recipientUser
    ? (entry.recipientUser.displayName ?? entry.recipientUser.userName)
    : entry.recipientName;
  const title = [recipient, entry.ticket, entry.comment]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex min-w-0 items-center gap-2" title={title || undefined}>
      {recipient && (
        <span className="text-foreground inline-flex max-w-48 shrink-0 items-center gap-1">
          <IconUser className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{recipient}</span>
        </span>
      )}
      {entry.ticket && (
        <span className="bg-muted inline-flex max-w-40 shrink-0 items-center gap-1 rounded px-1.5 font-mono text-[11px]">
          <IconTicket className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{entry.ticket}</span>
        </span>
      )}
      {entry.comment && <span className="truncate">{entry.comment}</span>}
    </div>
  );
}
