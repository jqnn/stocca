"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconBarcode,
  IconCamera,
  IconCameraOff,
  IconCheck,
  IconMinus,
  IconPackageExport,
  IconPackageImport,
  IconPackages,
  IconPlus,
  IconRefresh,
  IconTruckReturn,
  IconX,
} from "@tabler/icons-react";
import { Role, WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { SegmentedControl } from "~/components/ui/segmented-control";
import { DataView } from "~/components/states/data-view";
import { NoWarehouses } from "~/components/inventory/no-warehouses";
import { Skeleton } from "~/components/ui/skeleton";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { useActiveWarehouse } from "~/components/inventory/use-active-warehouse";
import { Quantity } from "~/components/inventory/format";
import {
  inventoryErrorMessage,
  showInventoryError,
} from "~/components/inventory/errors";
import { describeError } from "~/lib/load-error";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { QUANTITY_MAX } from "~/lib/validators/limits";
import { cn } from "~/lib/utils";
import { CameraScanner } from "~/app/dashboard/scan/camera-scanner";
import {
  EMPTY_RECIPIENT,
  RecipientInput,
  recipientPayload,
  type RecipientValue,
} from "~/components/inventory/recipient-input";
import { Label } from "~/components/ui/label";
import { TICKET_MAX } from "~/lib/validators/limits";

type Mode = "WITHDRAWAL" | "RECEIPT" | "RETURN";

/**
 * Look and wording of each mode. Its colour frames the barcode field and the
 * scanned article, so a wrong mode is noticed before booking.
 */
const MODES = {
  WITHDRAWAL: {
    icon: IconPackageExport,
    iconClass: "text-red-600",
    scanClass: "border-red-500/60 bg-red-500/5",
    cardClass: "border-red-500/50",
    buttonClass: "bg-red-600 hover:bg-red-700",
    book: "inventory.scan.bookWithdrawal",
    booked: "inventory.scan.withdrawn",
    bookKit: "inventory.scan.bookKitWithdrawal",
    kitBooked: "inventory.scan.kitWithdrawn",
    person: {
      label: "inventory.recipient.label",
      hint: "inventory.recipient.stickyHint",
    },
  },
  RECEIPT: {
    icon: IconPackageImport,
    iconClass: "text-emerald-600",
    scanClass: "border-emerald-500/60 bg-emerald-500/5",
    cardClass: "border-emerald-500/50",
    buttonClass: "bg-emerald-600 hover:bg-emerald-700",
    book: "inventory.scan.bookReceipt",
    booked: "inventory.scan.received",
    bookKit: "inventory.scan.bookKitReceipt",
    kitBooked: "inventory.scan.kitReceived",
    // a delivery comes from a supplier, not from a person
    person: null,
  },
  RETURN: {
    icon: IconTruckReturn,
    iconClass: "text-indigo-600",
    scanClass: "border-indigo-500/60 bg-indigo-500/5",
    cardClass: "border-indigo-500/50",
    buttonClass: "bg-indigo-600 hover:bg-indigo-700",
    book: "inventory.scan.bookReturn",
    booked: "inventory.scan.returned",
    bookKit: "inventory.scan.bookKitReturn",
    kitBooked: "inventory.scan.kitReturned",
    person: {
      label: "inventory.recipient.returnLabel",
      hint: "inventory.recipient.returnStickyHint",
    },
  },
} as const;
type Article = NonNullable<RouterOutputs["article"]["byCode"]>;
type Kit = NonNullable<RouterOutputs["kit"]["byCode"]>;

type PendingArticle = {
  kind: "article";
  article: Article;
  quantity: number;
  comment: string;
};
/** A scanned kit; `quantity` counts kits. */
type PendingKit = {
  kind: "kit";
  kit: Kit;
  quantity: number;
  comment: string;
};
type Pending = PendingArticle | PendingKit;

const codeOf = (entry: Pending) =>
  entry.kind === "kit" ? entry.kit.code : entry.article.code;

type Done = {
  id: number;
  /** All bookings to undo (several for a kit). */
  ids: number[];
  type: Mode;
  name: string;
  unit: Article["unit"] | null;
  quantity: number;
  stockAfter: number;
  canUndo: boolean;
  undone: boolean;
};

type Problem =
  | { kind: "unknown"; code: string }
  /** The code could not be looked up at all. */
  | { kind: "failed"; code: string; message: string }
  | { kind: "inactive"; code: string; name: string };

export function ScanView() {
  const t = useTranslations();
  const utils = api.useUtils();
  const { warehouses, active, setActive, loading, query, none } =
    useActiveWarehouse();
  const { data: globalRole } = api.user.getRole.useQuery();

  const [mode, setMode] = React.useState<Mode>("WITHDRAWAL");
  const [input, setInput] = React.useState("");
  const [pending, setPendingState] = React.useState<Pending | null>(null);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const [done, setDone] = React.useState<Done[]>([]);
  const [camera, setCamera] = React.useState(false);
  // person and ticket stay set for the following withdrawals and returns
  const [recipient, setRecipient] =
    React.useState<RecipientValue>(EMPTY_RECIPIENT);
  const [ticket, setTicket] = React.useState("");

  const inputRef = React.useRef<HTMLInputElement>(null);
  const pendingRef = React.useRef<Pending | null>(null);
  const queue = React.useRef<Promise<void>>(Promise.resolve());
  /** Bookings already undone, so a second try skips them. */
  const reversed = React.useRef(new Set<number>());

  const setPending = React.useCallback((next: Pending | null) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  const warehouseId = active?.id ?? null;
  const canBook =
    active !== null && hasWarehouseRole(active.role, WarehouseRole.STAFF);
  const canCreate = globalRole !== undefined && globalRole !== Role.USER;

  const bookMutation = api.booking.book.useMutation();
  const bookKitMutation = api.kit.book.useMutation();
  const reverseMutation = api.booking.reverse.useMutation();

  const focusInput = React.useCallback(() => {
    // not while the user edits quantity or comment
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused !== document.body &&
      focused.closest("[data-scan-card]")
    ) {
      return;
    }
    inputRef.current?.focus();
  }, []);

  const undo = React.useCallback(
    async (id: number, ids: number[] = [id]) => {
      const open = ids.filter((id) => !reversed.current.has(id));
      try {
        for (const bookingId of open) {
          await reverseMutation.mutateAsync({ id: bookingId });
          reversed.current.add(bookingId);
        }
        setDone((list) =>
          list.map((entry) =>
            entry.id === id ? { ...entry, undone: true } : entry,
          ),
        );
        toast(t("inventory.scan.undone"));
        void utils.booking.invalidate();
      } catch (error) {
        const done = ids.filter((id) => reversed.current.has(id)).length;
        if (done === 0) {
          showInventoryError(t, error);
          return;
        }
        // part of a kit is already back; another try only takes the rest
        toast.warning(
          t("inventory.scan.undoPartial", { done, total: ids.length }),
          { description: t("inventory.scan.undoPartialHint"), duration: 8000 },
        );
        void utils.booking.invalidate();
      }
    },
    [reverseMutation, t, utils],
  );

  /** Books the pending kit: one booking per article. */
  const commitKit = React.useCallback(
    async (entry: PendingKit) => {
      if (!warehouseId) return false;
      const result = await bookKitMutation.mutateAsync({
        type: mode,
        kitId: entry.kit.id,
        warehouseId,
        quantity: entry.quantity,
        comment: entry.comment || null,
        ...(MODES[mode].person && {
          ...recipientPayload(recipient),
          ticket: ticket.trim() || null,
        }),
      });
      setPending(null);
      const ids = result.bookings.map((booking) => booking.id);
      const record: Done = {
        id: ids[0] ?? 0,
        ids,
        type: mode,
        name: entry.kit.name,
        unit: null,
        quantity: mode === "WITHDRAWAL" ? -entry.quantity : entry.quantity,
        stockAfter: Number.NaN,
        canUndo: result.canUndo,
        undone: false,
      };
      setDone((list) => [record, ...list].slice(0, 8));
      const title = t(MODES[mode].kitBooked, {
        quantity: entry.quantity,
        name: entry.kit.name,
      });
      const warnings = result.bookings.filter(
        (booking) => booking.negative || booking.belowMinimum,
      ).length;
      const action = result.canUndo
        ? {
            label: t("inventory.scan.undo"),
            onClick: () => void undo(record.id, ids),
          }
        : undefined;
      if (warnings > 0) {
        toast.warning(title, {
          description: t("inventory.kits.bookedWarnings", { count: warnings }),
          action,
          duration: 8000,
        });
      } else {
        toast.success(title, {
          description: t("inventory.kits.booked", { count: ids.length }),
          action,
          duration: 6000,
        });
      }
      return true;
    },
    [
      warehouseId,
      bookKitMutation,
      mode,
      recipient,
      ticket,
      setPending,
      t,
      undo,
    ],
  );

  /** Books the pending article or kit; false if that failed. */
  const commit = React.useCallback(
    async (entry: Pending) => {
      if (!warehouseId || !canBook) return false;
      if (entry.kind === "kit") {
        try {
          const ok = await commitKit(entry);
          void utils.booking.summary.invalidate();
          void utils.booking.journal.invalidate();
          return ok;
        } catch (error) {
          showInventoryError(t, error);
          return false;
        }
      }
      try {
        const result = await bookMutation.mutateAsync({
          type: mode,
          articleId: entry.article.id,
          warehouseId,
          quantity: entry.quantity,
          comment: entry.comment || null,
          ...(MODES[mode].person && {
            ...recipientPayload(recipient),
            ticket: ticket.trim() || null,
          }),
        });
        setPending(null);
        const record: Done = {
          id: result.id,
          ids: [result.id],
          type: mode,
          name: entry.article.name,
          unit: entry.article.unit,
          quantity: result.quantity,
          stockAfter: result.stockAfter,
          canUndo: result.canUndo,
          undone: false,
        };
        setDone((list) => [record, ...list].slice(0, 8));

        const unit = t(`common.units.${entry.article.unit}`);
        const title = t(MODES[mode].booked, {
          quantity: entry.quantity,
          unit,
          name: entry.article.name,
        });
        const description = [
          t("inventory.scan.stockNow", { quantity: result.stockAfter, unit }),
          // the rest of a partial delivery
          ...(result.openOrder
            ? [
                t("inventory.scan.openOrder", {
                  quantity: result.openOrder,
                  unit,
                }),
              ]
            : []),
        ].join(" · ");
        const action = result.canUndo
          ? {
              label: t("inventory.scan.undo"),
              onClick: () => void undo(result.id),
            }
          : undefined;
        if (result.negative) {
          toast.error(title, {
            description: `${description} · ${t("inventory.scan.negative")}`,
            action,
            duration: 8000,
          });
        } else if (result.belowReserved) {
          toast.warning(title, {
            description: `${description} · ${t("inventory.scan.belowReserved", {
              reserved: result.reserved,
            })}`,
            action,
            duration: 8000,
          });
        } else if (result.belowMinimum) {
          toast.warning(title, {
            description: [
              description,
              // the free stock counts, which can be less than the stock shown
              ...(result.reserved > 0
                ? [
                    t("inventory.scan.reservedShort", {
                      reserved: result.reserved,
                    }),
                  ]
                : []),
              t("inventory.scan.belowMinimum", { minimum: result.minQuantity }),
            ].join(" · "),
            action,
            duration: 8000,
          });
        } else {
          toast.success(title, { description, action, duration: 6000 });
        }
        void utils.booking.summary.invalidate();
        void utils.booking.journal.invalidate();
        return true;
      } catch (error) {
        showInventoryError(t, error);
        return false;
      }
    },
    [
      warehouseId,
      canBook,
      bookMutation,
      commitKit,
      mode,
      recipient,
      ticket,
      setPending,
      t,
      undo,
      utils,
    ],
  );

  const process = React.useCallback(
    async (raw: string) => {
      const code = raw.trim();
      const current = pendingRef.current;

      // Enter without a code books the pending article
      if (!code) {
        if (current) await commit(current);
        return;
      }

      // the same label again: one more
      if (current && codeOf(current).toLowerCase() === code.toLowerCase()) {
        setPending({
          ...current,
          quantity: Math.min(current.quantity + 1, QUANTITY_MAX),
        });
        return;
      }

      // another article: book the previous one first
      if (current && !(await commit(current))) return;

      setProblem(null);
      const lookupFailed = (error: unknown) =>
        setProblem({
          kind: "failed",
          code,
          message: inventoryErrorMessage(t, error) ?? describeError(t, error),
        });
      let article: Article | null;
      try {
        article = await utils.article.byCode.fetch(
          { code, warehouseId },
          { staleTime: 0 },
        );
      } catch (error) {
        lookupFailed(error);
        return;
      }
      if (!article) {
        // not an article: maybe the label of a kit
        let kit: Kit | null = null;
        try {
          kit = await utils.kit.byCode.fetch(
            { code, warehouseId },
            { staleTime: 0 },
          );
        } catch (error) {
          lookupFailed(error);
          return;
        }
        if (!kit) {
          setProblem({ kind: "unknown", code });
        } else if (!kit.active) {
          setProblem({ kind: "inactive", code, name: kit.name });
        } else {
          setPending({ kind: "kit", kit, quantity: 1, comment: "" });
        }
        return;
      }
      if (!article.active) {
        setProblem({ kind: "inactive", code, name: article.name });
        return;
      }
      setPending({ kind: "article", article, quantity: 1, comment: "" });
    },
    [commit, setPending, t, utils, warehouseId],
  );

  const handleCode = React.useCallback(
    (code: string) => {
      // scans are handled strictly one after another
      queue.current = queue.current
        .then(() => process(code))
        .catch(() => undefined);
    },
    [process],
  );

  // a pending article belongs to the warehouse it was scanned in
  React.useEffect(() => {
    setPending(null);
    setProblem(null);
  }, [warehouseId, setPending]);

  React.useEffect(() => {
    focusInput();
  }, [focusInput, pending, mode, warehouseId]);

  if (none) return <NoWarehouses />;
  if (loading || !query.data) {
    return (
      <DataView
        query={{ ...query, data: undefined }}
        errorTitle={t("errors.load.warehouses")}
        skeleton={
          <div
            className="mx-auto flex w-full max-w-2xl flex-col gap-4"
            aria-busy="true"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Skeleton className="h-9 w-full sm:w-60" />
              <Skeleton className="h-10 w-full sm:w-56" />
            </div>
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-17 w-full rounded-xl" />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
        }
      >
        {() => null}
      </DataView>
    );
  }

  const { person, scanClass } = MODES[mode];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <WarehouseSelect
          warehouses={warehouses}
          value={warehouseId}
          onChange={(id) => id && setActive(id)}
        />
        <SegmentedControl
          label={t("inventory.scan.mode")}
          value={mode}
          onValueChange={setMode}
          className="h-10 self-stretch sm:ml-auto sm:self-auto [&>button]:h-9 [&>button]:flex-1"
          options={(["WITHDRAWAL", "RECEIPT", "RETURN"] as const).map(
            (value) => {
              const { icon: Icon, iconClass } = MODES[value];
              return {
                value,
                label: t(`common.bookingTypes.${value}`),
                icon: <Icon className={iconClass} />,
              };
            },
          )}
        />
      </div>

      {person && canBook && (
        <div
          data-scan-card
          className="bg-muted/40 grid gap-3 rounded-xl border p-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="scan-recipient" className="text-xs">
              {t(person.label)}
            </Label>
            <RecipientInput
              id="scan-recipient"
              value={recipient}
              onChange={setRecipient}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="scan-ticket" className="text-xs">
              {t("inventory.journal.ticket")}
            </Label>
            <Input
              id="scan-ticket"
              value={ticket}
              onChange={(event) => setTicket(event.target.value)}
              maxLength={TICKET_MAX}
              placeholder={t("inventory.recipient.ticketPlaceholder")}
              className="font-mono"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  inputRef.current?.focus();
                }
              }}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            disabled={!recipient.name && !ticket}
            onClick={() => {
              setRecipient(EMPTY_RECIPIENT);
              setTicket("");
              inputRef.current?.focus();
            }}
          >
            <IconX aria-hidden="true" />
            {t("inventory.recipient.reset")}
          </Button>
          <p className="text-muted-foreground text-xs sm:col-span-3">
            {t(person.hint)}
          </p>
        </div>
      )}

      {!canBook && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
          {t("inventory.readOnly")}
        </p>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleCode(input);
          setInput("");
        }}
        className={cn(
          "flex gap-2 rounded-xl border-2 p-2 transition-colors",
          scanClass,
        )}
      >
        <div className="relative flex-1">
          <IconBarcode
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2"
          />
          <Input
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={t("inventory.scan.placeholder")}
            aria-label={t("inventory.scan.placeholder")}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="go"
            className="bg-background h-12 pl-10 font-mono text-base"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          aria-pressed={camera}
          aria-label={
            camera
              ? t("inventory.scan.cameraOff")
              : t("inventory.scan.cameraOn")
          }
          title={
            camera
              ? t("inventory.scan.cameraOff")
              : t("inventory.scan.cameraOn")
          }
          onClick={() => setCamera((value) => !value)}
        >
          {camera ? <IconCameraOff /> : <IconCamera />}
        </Button>
      </form>

      {camera && <CameraScanner onCode={handleCode} />}

      {problem && (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/5 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
        >
          <IconAlertTriangle
            className="text-destructive size-6 shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {problem.kind === "unknown"
                ? t("inventory.scan.unknown")
                : problem.kind === "failed"
                  ? t("inventory.scan.lookupFailed")
                  : t("inventory.scan.inactive", { name: problem.name })}
            </p>
            {problem.kind === "failed" && (
              <p className="text-muted-foreground text-sm">{problem.message}</p>
            )}
            <p className="text-muted-foreground font-mono text-sm break-all">
              {problem.code}
            </p>
          </div>
          {problem.kind === "failed" && (
            <Button variant="outline" onClick={() => handleCode(problem.code)}>
              <IconRefresh aria-hidden="true" />
              {t("errors.retry")}
            </Button>
          )}
          {problem.kind === "unknown" && canCreate && (
            <Button asChild variant="outline">
              <Link
                href={`/dashboard/articles?new=1&code=${encodeURIComponent(problem.code)}`}
              >
                <IconPlus aria-hidden="true" />
                {t("inventory.scan.createWithCode")}
              </Link>
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("common.close")}
            onClick={() => setProblem(null)}
          >
            <IconX />
          </Button>
        </div>
      )}

      {pending ? (
        pending.kind === "kit" ? (
          <KitCard
            pending={pending}
            mode={mode}
            canBook={canBook}
            busy={bookKitMutation.isPending}
            onChange={setPending}
            onBook={() => handleCode("")}
            onDiscard={() => setPending(null)}
          />
        ) : (
          <PendingCard
            pending={pending}
            mode={mode}
            canBook={canBook}
            busy={bookMutation.isPending}
            onChange={setPending}
            onBook={() => handleCode("")}
            onDiscard={() => setPending(null)}
          />
        )
      ) : (
        !problem && (
          <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center text-sm">
            <IconBarcode className="size-8" aria-hidden="true" />
            <p>{t("inventory.scan.hint")}</p>
          </div>
        )
      )}

      {done.length > 0 && (
        <section aria-labelledby="scan-recent" className="flex flex-col gap-2">
          <h2
            id="scan-recent"
            className="text-muted-foreground text-xs font-medium tracking-wide uppercase"
          >
            {t("inventory.scan.recent")}
          </h2>
          <ul className="divide-y rounded-lg border">
            {done.map((entry) => (
              <li
                key={entry.id}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 text-sm",
                  entry.undone && "text-muted-foreground line-through",
                )}
              >
                <Quantity
                  value={entry.quantity}
                  unit={entry.unit ?? undefined}
                  signed
                />
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                {!Number.isNaN(entry.stockAfter) && (
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {t("inventory.scan.stockShort", {
                      quantity: entry.stockAfter,
                    })}
                  </span>
                )}
                {entry.canUndo && !entry.undone && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={reverseMutation.isPending}
                    onClick={() => void undo(entry.id, entry.ids)}
                  >
                    <IconArrowBackUp aria-hidden="true" />
                    {t("inventory.scan.undo")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function PendingCard({
  pending,
  mode,
  canBook,
  busy,
  onChange,
  onBook,
  onDiscard,
}: {
  pending: PendingArticle;
  mode: Mode;
  canBook: boolean;
  busy: boolean;
  onChange: (next: Pending) => void;
  onBook: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations();
  const { article } = pending;
  const stock = article.stock;
  const setQuantity = (quantity: number) =>
    onChange({
      ...pending,
      quantity: Math.max(1, Math.min(QUANTITY_MAX, quantity || 1)),
    });

  return (
    <div
      data-scan-card
      className={cn(
        "bg-card flex flex-col gap-4 rounded-xl border-2 p-4 shadow-sm",
        MODES[mode].cardClass,
      )}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          !(event.target instanceof HTMLButtonElement)
        ) {
          event.preventDefault();
          onBook();
        }
      }}
    >
      <div className="flex gap-4">
        {article.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- data URL
          <img
            src={article.image}
            alt=""
            className="size-20 shrink-0 rounded-lg border object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="bg-muted text-muted-foreground grid size-20 shrink-0 place-items-center rounded-lg"
          >
            <IconBarcode className="size-8" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <Link
            href={`/dashboard/articles/${article.id}`}
            className="font-display line-clamp-2 text-lg leading-tight font-semibold wrap-anywhere hover:underline"
            title={article.name}
          >
            {article.name}
          </Link>
          <p className="text-muted-foreground font-mono text-xs wrap-anywhere">
            {article.code} · {article.category.name}
          </p>
          <p className="mt-1 text-sm">
            {t("inventory.scan.inStock")}{" "}
            <Quantity
              value={stock?.quantity ?? 0}
              unit={article.unit}
              minQuantity={stock?.minQuantity ?? 0}
              reserved={stock?.reserved ?? 0}
            />
            {stock && stock.reserved > 0 && (
              <span className="text-amber-700 dark:text-amber-400">
                {" "}
                ·{" "}
                {t("inventory.scan.reservedShort", {
                  reserved: stock.reserved,
                })}
              </span>
            )}
            {stock?.location && (
              <span className="text-muted-foreground"> · {stock.location}</span>
            )}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          aria-label={t("inventory.scan.less")}
          onClick={() => setQuantity(pending.quantity - 1)}
          disabled={pending.quantity <= 1}
        >
          <IconMinus />
        </Button>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={QUANTITY_MAX}
          value={pending.quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber)}
          aria-label={t("inventory.scan.quantity")}
          className="h-12 w-24 text-center text-lg font-semibold tabular-nums"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          aria-label={t("inventory.scan.more")}
          onClick={() => setQuantity(pending.quantity + 1)}
        >
          <IconPlus />
        </Button>
        <span className="text-muted-foreground text-sm">
          {t(`common.unitNames.${article.unit}`)}
        </span>
      </div>

      <Input
        value={pending.comment}
        onChange={(event) =>
          onChange({ ...pending, comment: event.target.value })
        }
        maxLength={1000}
        placeholder={t("inventory.scan.comment")}
        aria-label={t("inventory.scan.comment")}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="lg"
          loading={busy}
          disabled={!canBook}
          onClick={onBook}
          className={cn(
            "h-12 flex-1 text-base text-white",
            MODES[mode].buttonClass,
          )}
        >
          <IconCheck aria-hidden="true" />
          {t(MODES[mode].book, { quantity: pending.quantity })}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="h-12"
          onClick={onDiscard}
        >
          {t("inventory.scan.discard")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {t("inventory.scan.autoBookHint")}
      </p>
    </div>
  );
}

/** A scanned kit: its articles with their stock, and how many kits. */
function KitCard({
  pending,
  mode,
  canBook,
  busy,
  onChange,
  onBook,
  onDiscard,
}: {
  pending: PendingKit;
  mode: Mode;
  canBook: boolean;
  busy: boolean;
  onChange: (next: Pending) => void;
  onBook: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations();
  const { kit } = pending;
  const withdrawal = mode === "WITHDRAWAL";
  const setQuantity = (quantity: number) =>
    onChange({
      ...pending,
      quantity: Math.max(1, Math.min(QUANTITY_MAX, quantity || 1)),
    });

  return (
    <div
      data-scan-card
      className={cn(
        "bg-card flex flex-col gap-4 rounded-xl border-2 p-4 shadow-sm",
        MODES[mode].cardClass,
      )}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          !(event.target instanceof HTMLButtonElement)
        ) {
          event.preventDefault();
          onBook();
        }
      }}
    >
      <div className="flex items-start gap-3">
        <div
          aria-hidden="true"
          className="bg-primary/10 text-primary grid size-12 shrink-0 place-items-center rounded-lg"
        >
          <IconPackages className="size-6" />
        </div>
        <div className="min-w-0 flex-1">
          <Link
            href={`/dashboard/kits/${kit.id}`}
            className="font-display line-clamp-2 text-lg leading-tight font-semibold wrap-anywhere hover:underline"
            title={kit.name}
          >
            {kit.name}
          </Link>
          <p className="text-muted-foreground font-mono text-xs">
            {kit.code} · {t("inventory.kits.kitLabel")}
          </p>
        </div>
      </div>
      <ul className="divide-y rounded-lg border text-sm">
        {kit.items.map((item) => {
          const needed = item.quantity * pending.quantity;
          const short = withdrawal && item.stock - item.reserved < needed;
          return (
            <li
              key={item.article.id}
              className="flex items-center gap-3 px-3 py-1.5"
            >
              <span className="w-12 shrink-0 font-medium tabular-nums">
                {needed}×
              </span>
              <span className="min-w-0 flex-1 truncate">
                {item.article.name}
              </span>
              <span
                className={cn(
                  "text-xs tabular-nums",
                  short
                    ? "text-destructive font-medium"
                    : "text-muted-foreground",
                )}
              >
                {t("inventory.scan.stockShort", { quantity: item.stock })}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          aria-label={t("inventory.scan.less")}
          onClick={() => setQuantity(pending.quantity - 1)}
          disabled={pending.quantity <= 1}
        >
          <IconMinus />
        </Button>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={QUANTITY_MAX}
          value={pending.quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber)}
          aria-label={t("inventory.kits.kitQuantity")}
          className="h-12 w-24 text-center text-lg font-semibold tabular-nums"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-12"
          aria-label={t("inventory.scan.more")}
          onClick={() => setQuantity(pending.quantity + 1)}
        >
          <IconPlus />
        </Button>
        <span className="text-muted-foreground text-sm">
          {t("inventory.kits.kitUnit")}
        </span>
      </div>
      <Input
        value={pending.comment}
        onChange={(event) =>
          onChange({ ...pending, comment: event.target.value })
        }
        maxLength={1000}
        placeholder={t("inventory.scan.comment")}
        aria-label={t("inventory.scan.comment")}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="lg"
          loading={busy}
          disabled={!canBook || kit.items.length === 0}
          onClick={onBook}
          className={cn(
            "h-12 flex-1 text-base text-white",
            MODES[mode].buttonClass,
          )}
        >
          <IconCheck aria-hidden="true" />
          {t(MODES[mode].bookKit, { quantity: pending.quantity })}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="h-12"
          onClick={onDiscard}
        >
          {t("inventory.scan.discard")}
        </Button>
      </div>
    </div>
  );
}
