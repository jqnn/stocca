/**
 * Stock bookings. Every change of `Stock.quantity` goes through here: it
 * happens in one transaction together with the `Booking` row that explains
 * it, so the journal always adds up to the stock.
 */
import { randomUUID } from "node:crypto";
import {
  BookingType,
  Prisma,
  ReservationStatus,
  WarehouseRole,
  type PrismaClient,
} from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import {
  reopenOrder,
  settleOrder,
  type PendingOrder,
} from "~/server/pending-order";

export type Db = Pick<PrismaClient, "$transaction">;
export type Tx = Prisma.TransactionClient;

/** Booking types a user books directly (scan view, article page). */
export type DirectBookingType =
  | typeof BookingType.WITHDRAWAL
  | typeof BookingType.RECEIPT
  | typeof BookingType.RETURN
  | typeof BookingType.INITIAL;

/** Sign of the stock change of a direct booking. */
export function signedQuantity(type: DirectBookingType, quantity: number) {
  return type === BookingType.WITHDRAWAL ? -quantity : quantity;
}

export type StockState = {
  quantity: number;
  minQuantity: number;
  /** Part of the stock held by open reservations. */
  reserved?: number;
};

/** Warnings shown after a booking. */
export function stockWarnings({
  quantity,
  minQuantity,
  reserved = 0,
}: StockState) {
  return {
    negative: quantity < 0,
    belowMinimum: minQuantity > 0 && quantity - reserved < minQuantity,
  };
}

export type BookingResult = {
  id: number;
  type: BookingType;
  articleId: number;
  warehouseId: number;
  quantity: number;
  stockAfter: number;
  minQuantity: number;
  negative: boolean;
  belowMinimum: boolean;
  /** Pieces still on order after a receipt; null if nothing is left. */
  openOrder: number | null;
  createdAt: Date;
};

function bad(message: string, code: TRPCError["code"] = "CONFLICT") {
  return new TRPCError({ code, message });
}

/** Deadlocks, lock timeouts and write conflicts are retried a few times. */
function isRetryable(error: unknown) {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  ) {
    return true;
  }
  // 1020: MariaDB 11.6+ "Record has changed since last read", 1213: deadlock
  return (
    error instanceof Prisma.PrismaClientUnknownRequestError &&
    /\b(1020|1213)\b/.test(error.message)
  );
}

/**
 * Runs a booking transaction. READ COMMITTED: every statement sees the
 * latest committed stock, and the row lock taken by `lockStock` serialises
 * bookings of the same stock row (REPEATABLE READ snapshots would make
 * MariaDB abort concurrent bookings instead).
 */
export async function inTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: 15_000,
      });
    } catch (error) {
      if (!isRetryable(error) || attempt >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt));
    }
  }
}

export async function assertBookable(
  tx: Tx,
  articleId: number,
  warehouseIds: number[],
  { allowInactiveArticle = false } = {},
) {
  const [article, warehouses] = await Promise.all([
    tx.article.findUnique({
      where: { id: articleId },
      select: { active: true },
    }),
    tx.warehouse.findMany({
      where: { id: { in: warehouseIds } },
      select: { id: true, archived: true },
    }),
  ]);
  if (!article || warehouses.length !== new Set(warehouseIds).size) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
  if (warehouses.some((warehouse) => warehouse.archived)) {
    throw bad(INVENTORY_ERRORS.WAREHOUSE_ARCHIVED);
  }
  if (!article.active && !allowInactiveArticle) {
    throw bad(INVENTORY_ERRORS.ARTICLE_INACTIVE);
  }
}

/**
 * Locks the stock row (creating it with 0 if missing) and returns it. The
 * no-op increment takes the row lock, so concurrent bookings of the same
 * article and warehouse queue up instead of reading stale quantities.
 */
export async function lockStock(
  tx: Tx,
  articleId: number,
  warehouseId: number,
) {
  const where = { articleId, warehouseId };
  const lock = () =>
    tx.stock.updateMany({ where, data: { quantity: { increment: 0 } } });
  // the usual case: lock the existing row directly (an INSERT IGNORE first
  // would take a shared lock and deadlock concurrent bookings)
  if ((await lock()).count === 0) {
    await tx.stock.createMany({ data: [where], skipDuplicates: true });
    await lock();
  }
  return tx.stock.findUniqueOrThrow({
    where: { articleId_warehouseId: where },
    select: {
      quantity: true,
      minQuantity: true,
      orderedAt: true,
      orderedQuantity: true,
      orderedById: true,
    },
  });
}

type PostInput = {
  type: BookingType;
  articleId: number;
  warehouseId: number;
  /** Signed change of the stock. */
  quantity: number;
  comment?: string | null;
  userId: number | null;
  transferId?: string | null;
  reversalOfId?: number | null;
  stocktakeId?: number | null;
  kitId?: number | null;
  reservationId?: number | null;
  /** The order a reversed receipt had settled, to open it again. */
  reopens?: PendingOrder | null;
} & Partial<Recipient>;

/** Who received a withdrawal (or returns it) and the ticket it belongs to. */
export type Recipient = {
  recipientUserId: number | null;
  recipientName: string | null;
  ticket: string | null;
};

/**
 * Checks the recipient user and keeps either the user or the free-text
 * name, never both.
 */
export async function resolveRecipient(
  tx: Tx,
  input: Partial<Recipient>,
): Promise<Recipient> {
  const recipientUserId = input.recipientUserId ?? null;
  if (recipientUserId !== null) {
    const user = await tx.user.findUnique({
      where: { id: recipientUserId },
      select: { id: true },
    });
    if (!user) throw new TRPCError({ code: "BAD_REQUEST" });
  }
  return {
    recipientUserId,
    recipientName:
      recipientUserId === null ? (input.recipientName ?? null) : null,
    ticket: input.ticket ?? null,
  };
}

/** Changes the stock and writes the matching journal row. */
export async function post(tx: Tx, input: PostInput): Promise<BookingResult> {
  const before = await lockStock(tx, input.articleId, input.warehouseId);
  // only goods receipts count against a pending order
  const order =
    input.type === BookingType.RECEIPT
      ? settleOrder(before, input.quantity)
      : null;
  const reopened = input.reopens ? reopenOrder(before, input.reopens) : null;
  const stock = await tx.stock.update({
    where: {
      articleId_warehouseId: {
        articleId: input.articleId,
        warehouseId: input.warehouseId,
      },
    },
    data: {
      quantity: { increment: input.quantity },
      ...pendingOrderOf(order?.open ?? reopened),
    },
    select: { quantity: true, minQuantity: true },
  });
  const booking = await tx.booking.create({
    data: {
      type: input.type,
      articleId: input.articleId,
      warehouseId: input.warehouseId,
      quantity: input.quantity,
      stockAfter: stock.quantity,
      comment: input.comment ?? null,
      userId: input.userId,
      transferId: input.transferId ?? null,
      reversalOfId: input.reversalOfId ?? null,
      recipientUserId: input.recipientUserId ?? null,
      recipientName: input.recipientName ?? null,
      ticket: input.ticket ?? null,
      stocktakeId: input.stocktakeId ?? null,
      kitId: input.kitId ?? null,
      reservationId: input.reservationId ?? null,
      ...pendingOrderOf(order?.settled),
    },
    select: { id: true, createdAt: true },
  });
  return {
    id: booking.id,
    type: input.type,
    articleId: input.articleId,
    warehouseId: input.warehouseId,
    quantity: input.quantity,
    stockAfter: stock.quantity,
    minQuantity: stock.minQuantity,
    openOrder: order?.open.orderedQuantity ?? null,
    createdAt: booking.createdAt,
    ...stockWarnings(stock),
  };
}

/** Exactly the columns of an order (`lockStock` returns more than those). */
function pendingOrderOf(order: PendingOrder | null | undefined) {
  if (!order) return {};
  const { orderedAt, orderedQuantity, orderedById } = order;
  return { orderedAt, orderedQuantity, orderedById };
}

/** Withdrawal, receipt, return or initial stock. The caller checks the role. */
export function book(
  db: Db,
  input: {
    type: DirectBookingType;
    articleId: number;
    warehouseId: number;
    quantity: number;
    comment?: string | null;
    userId: number;
  } & Partial<Recipient>,
) {
  return inTransaction(db, async (tx) => {
    await assertBookable(tx, input.articleId, [input.warehouseId]);
    return post(tx, {
      ...input,
      ...(await resolveRecipient(tx, input)),
      quantity: signedQuantity(input.type, input.quantity),
    });
  });
}

/** Moves stock between two warehouses as a linked pair of bookings. */
export function transfer(
  db: Db,
  input: {
    articleId: number;
    fromWarehouseId: number;
    toWarehouseId: number;
    quantity: number;
    comment?: string | null;
    userId: number;
  },
) {
  return inTransaction(db, async (tx) => {
    await assertBookable(tx, input.articleId, [
      input.fromWarehouseId,
      input.toWarehouseId,
    ]);
    // lock both rows in a fixed order so opposite transfers cannot deadlock
    for (const warehouseId of [input.fromWarehouseId, input.toWarehouseId].sort(
      (a, b) => a - b,
    )) {
      await lockStock(tx, input.articleId, warehouseId);
    }
    const transferId = randomUUID();
    const common = {
      articleId: input.articleId,
      comment: input.comment,
      userId: input.userId,
      transferId,
    };
    const out = await post(tx, {
      ...common,
      type: BookingType.TRANSFER_OUT,
      warehouseId: input.fromWarehouseId,
      quantity: -input.quantity,
    });
    const into = await post(tx, {
      ...common,
      type: BookingType.TRANSFER_IN,
      warehouseId: input.toWarehouseId,
      quantity: input.quantity,
    });
    return { out, in: into };
  });
}

/**
 * Stocktaking: books the difference between the counted and the current
 * stock. Also allowed for deactivated articles, so their remaining stock can
 * be counted out.
 */
export function adjust(
  db: Db,
  input: {
    articleId: number;
    warehouseId: number;
    counted: number;
    comment: string;
    userId: number;
  },
) {
  return inTransaction(db, async (tx) => {
    await assertBookable(tx, input.articleId, [input.warehouseId], {
      allowInactiveArticle: true,
    });
    const current = await lockStock(tx, input.articleId, input.warehouseId);
    return post(tx, {
      type: BookingType.ADJUSTMENT,
      articleId: input.articleId,
      warehouseId: input.warehouseId,
      quantity: input.counted - current.quantity,
      comment: input.comment,
      userId: input.userId,
    });
  });
}

export type ReversibleBooking = {
  type: BookingType;
  userId: number | null;
  createdAt: Date;
  reversed: boolean;
};

/**
 * Why the caller may not reverse the booking, or null if they may. Managers
 * may reverse any booking; staff only their own, within the window set by
 * the administrator (0 turns that off).
 */
export function reversalDenial(
  booking: ReversibleBooking,
  {
    userId,
    role,
    windowMinutes,
    now = new Date(),
  }: {
    userId: number;
    /** The caller's lowest role in the warehouses involved. */
    role: WarehouseRole;
    windowMinutes: number;
    now?: Date;
  },
): keyof typeof INVENTORY_ERRORS | "FORBIDDEN" | null {
  if (booking.type === BookingType.REVERSAL) return "NOT_REVERSIBLE";
  if (booking.reversed) return "ALREADY_REVERSED";
  if (role === WarehouseRole.MANAGER) return null;
  if (role !== WarehouseRole.STAFF || booking.userId !== userId) {
    return "FORBIDDEN";
  }
  if (!canStillUndo(booking.createdAt, windowMinutes, now)) {
    return "REVERSAL_WINDOW_CLOSED";
  }
  return null;
}

/** Whether a booking from `createdAt` is still inside the reversal window. */
export function canStillUndo(
  createdAt: Date,
  windowMinutes: number,
  now = new Date(),
) {
  return (
    windowMinutes > 0 &&
    now.getTime() - createdAt.getTime() <= windowMinutes * 60_000
  );
}

/**
 * Locks the reservation while it is open, so nobody else issues or closes it
 * at the same time. False if it is closed or does not exist.
 */
export async function lockOpenReservation(tx: Tx, id: number) {
  const { count } = await tx.reservation.updateMany({
    where: { id, status: ReservationStatus.OPEN },
    data: { status: ReservationStatus.OPEN },
  });
  return count > 0;
}

/**
 * Takes back what a reversed withdrawal had issued of a reservation. While
 * the reservation is open, the pieces are reserved again.
 */
async function reserveAgain(
  tx: Tx,
  booking: {
    type: BookingType;
    articleId: number;
    quantity: number;
    reservationId: number | null;
  },
) {
  const { reservationId, articleId, quantity } = booking;
  if (booking.type !== BookingType.WITHDRAWAL || reservationId === null) return;
  if (!(await lockOpenReservation(tx, reservationId))) return;
  await tx.reservationItem.updateMany({
    where: { reservationId, articleId },
    // a withdrawal is negative
    data: { issued: { increment: quantity } },
  });
}

/** The booking plus, for a transfer, its other half. */
export async function loadReversalTargets(tx: Pick<Tx, "booking">, id: number) {
  const booking = await tx.booking.findUnique({
    where: { id },
    include: { reversedBy: { select: { id: true } } },
  });
  if (!booking) throw new TRPCError({ code: "NOT_FOUND" });
  // reversals of a transfer keep its transferId but are never targets
  if (!booking.transferId || booking.type === BookingType.REVERSAL) {
    return [booking];
  }
  return tx.booking.findMany({
    where: {
      transferId: booking.transferId,
      type: { in: [BookingType.TRANSFER_OUT, BookingType.TRANSFER_IN] },
    },
    include: { reversedBy: { select: { id: true } } },
    orderBy: { id: "asc" },
  });
}

/**
 * Undoes a booking with a counter-booking (for a transfer: both halves).
 * `authorize` gets the bookings and throws if the caller may not reverse
 * them; it runs inside the transaction.
 */
export function reverse(
  db: Db,
  input: { id: number; comment?: string | null; userId: number },
  authorize: (
    targets: Awaited<ReturnType<typeof loadReversalTargets>>,
  ) => Promise<void>,
) {
  return inTransaction(db, async (tx) => {
    const targets = await loadReversalTargets(tx, input.id);
    await authorize(targets);
    const archived = await tx.warehouse.count({
      where: {
        id: { in: targets.map((target) => target.warehouseId) },
        archived: true,
      },
    });
    if (archived > 0) throw bad(INVENTORY_ERRORS.WAREHOUSE_ARCHIVED);

    const results: BookingResult[] = [];
    for (const target of [...targets].sort(
      (a, b) => a.warehouseId - b.warehouseId,
    )) {
      try {
        await reserveAgain(tx, target);
        results.push(
          await post(tx, {
            type: BookingType.REVERSAL,
            articleId: target.articleId,
            warehouseId: target.warehouseId,
            quantity: -target.quantity,
            comment: input.comment,
            userId: input.userId,
            transferId: target.transferId,
            reversalOfId: target.id,
            reopens: target,
          }),
        );
      } catch (error) {
        // a concurrent reversal won the unique `reversalOfId`
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw bad(INVENTORY_ERRORS.ALREADY_REVERSED);
        }
        throw error;
      }
    }
    return results;
  });
}

export { bad as inventoryError };
