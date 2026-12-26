/**
 * Reservations set articles aside in a warehouse. While open, what has not
 * been issued yet lowers the available stock (stock on hand minus reserved),
 * which every minimum check uses. Issuing books articles as withdrawals to
 * the recipient, all at once or in parts; the last part closes the
 * reservation.
 */
import { BookingType, ReservationStatus } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import type { db as appDb } from "~/server/db";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import {
  assertBookable,
  inTransaction,
  inventoryError,
  lockOpenReservation,
  post,
  stockWarnings,
  type BookingResult,
  type Db,
  type Tx,
} from "~/server/bookings";

type ReadDb = Pick<typeof appDb, "reservation">;

/** Reserved pieces per article and warehouse, from open reservations. */
export async function loadReserved(
  db: ReadDb,
  where: { warehouseId?: number; articleIds?: number[] } = {},
) {
  const items = where.articleIds && { articleId: { in: where.articleIds } };
  // Prisma reads the two tables one after the other. This way round, a
  // reservation deleted in between just has no items; an item without its
  // reservation would fail the whole request.
  const reservations = await db.reservation.findMany({
    where: {
      status: ReservationStatus.OPEN,
      ...(where.warehouseId && { warehouseId: where.warehouseId }),
      ...(items && { items: { some: items } }),
    },
    select: {
      warehouseId: true,
      items: {
        where: items,
        select: { articleId: true, quantity: true, issued: true },
      },
    },
  });
  const reserved = new Map<string, number>();
  const articleIds = new Set<number>();
  for (const { warehouseId, items } of reservations) {
    for (const item of items) {
      const key = reservedKey(item.articleId, warehouseId);
      reserved.set(key, (reserved.get(key) ?? 0) + remainingOf(item));
      articleIds.add(item.articleId);
    }
  }
  return {
    of: (articleId: number, warehouseId: number) =>
      reserved.get(reservedKey(articleId, warehouseId)) ?? 0,
    /** Articles with an open reservation in any of the warehouses. */
    articleIds: [...articleIds],
  };
}

export type Reserved = Awaited<ReturnType<typeof loadReserved>>;

/**
 * Adds to booking results what open reservations hold of the stock, and
 * counts it in the warnings: reserved pieces are not free to be taken.
 */
export async function withReserved<T extends BookingResult>(
  db: ReadDb,
  results: T[],
) {
  const reserved = await loadReserved(db, {
    articleIds: [...new Set(results.map((result) => result.articleId))],
  });
  return results.map((result) => {
    const held = reserved.of(result.articleId, result.warehouseId);
    return {
      ...result,
      reserved: held,
      /** The stock no longer covers the open reservations. */
      belowReserved: held > 0 && result.stockAfter < held,
      ...stockWarnings({
        quantity: result.stockAfter,
        minQuantity: result.minQuantity,
        reserved: held,
      }),
    };
  });
}

/** Pieces of a reservation line that are still to be handed out. */
export function remainingOf(item: { quantity: number; issued: number }) {
  return item.quantity - item.issued;
}

function reservedKey(articleId: number, warehouseId: number) {
  return `${articleId}:${warehouseId}`;
}

function closedError() {
  return inventoryError(INVENTORY_ERRORS.RESERVATION_CLOSED);
}

/** Loads the reservation and throws unless it is still open. */
export async function openReservation(
  db: {
    reservation: {
      findUnique(args: {
        where: { id: number };
        select: { id: true; warehouseId: true; status: true; title: true };
      }): Promise<{
        id: number;
        warehouseId: number;
        status: ReservationStatus;
        title: string;
      } | null>;
    };
  },
  id: number,
) {
  const reservation = await db.reservation.findUnique({
    where: { id },
    select: { id: true, warehouseId: true, status: true, title: true },
  });
  if (!reservation) throw new TRPCError({ code: "NOT_FOUND" });
  if (reservation.status !== ReservationStatus.OPEN) throw closedError();
  return reservation;
}

/** Locks the reservation; throws unless it exists and is still open. */
async function lockOpen(tx: Tx, id: number) {
  if (await lockOpenReservation(tx, id)) return;
  const exists = await tx.reservation.count({ where: { id } });
  if (!exists) throw new TRPCError({ code: "NOT_FOUND" });
  throw closedError();
}

type Line = { articleId: number; quantity: number };

/** What to issue of each article: the wanted pieces, or all that are left. */
function linesToIssue(
  items: { articleId: number; quantity: number; issued: number }[],
  wanted: Line[] | null | undefined,
): Line[] {
  const remaining = new Map(
    items.map((item) => [item.articleId, remainingOf(item)]),
  );
  const lines = new Map<number, number>(wanted ? [] : remaining);
  for (const { articleId, quantity } of wanted ?? []) {
    const total = (lines.get(articleId) ?? 0) + quantity;
    if (total > (remaining.get(articleId) ?? 0)) {
      throw inventoryError(INVENTORY_ERRORS.RESERVATION_EXCEEDED);
    }
    lines.set(articleId, total);
  }
  const result = [...lines]
    .map(([articleId, quantity]) => ({ articleId, quantity }))
    .filter((line) => line.quantity > 0)
    // a fixed order, so two issues of the same articles cannot deadlock
    .sort((a, b) => a.articleId - b.articleId);
  if (result.length === 0) {
    throw inventoryError(INVENTORY_ERRORS.RESERVATION_EMPTY);
  }
  return result;
}

/**
 * Issues the reservation: books the articles as withdrawals to the recipient
 * (with the ticket), in one transaction. `items` hands out only a part; the
 * reservation closes once nothing is left.
 */
export function fulfillReservation(
  db: Db,
  input: {
    id: number;
    comment: string | null;
    userId: number;
    items?: Line[] | null;
  },
): Promise<{ bookings: BookingResult[]; closed: boolean }> {
  return inTransaction(db, async (tx) => {
    await lockOpen(tx, input.id);
    const reservation = await tx.reservation.findUniqueOrThrow({
      where: { id: input.id },
      select: {
        warehouseId: true,
        title: true,
        recipientUserId: true,
        recipientName: true,
        ticket: true,
        items: { select: { articleId: true, quantity: true, issued: true } },
      },
    });

    const bookings: BookingResult[] = [];
    for (const line of linesToIssue(reservation.items, input.items)) {
      await assertBookable(tx, line.articleId, [reservation.warehouseId]);
      bookings.push(
        await post(tx, {
          type: BookingType.WITHDRAWAL,
          articleId: line.articleId,
          warehouseId: reservation.warehouseId,
          quantity: -line.quantity,
          comment: input.comment ?? reservation.title,
          userId: input.userId,
          reservationId: input.id,
          recipientUserId: reservation.recipientUserId,
          recipientName: reservation.recipientName,
          ticket: reservation.ticket,
        }),
      );
      await tx.reservationItem.update({
        where: {
          reservationId_articleId: {
            reservationId: input.id,
            articleId: line.articleId,
          },
        },
        data: { issued: { increment: line.quantity } },
      });
    }

    const reserved = reservation.items.reduce(
      (sum, item) => sum + remainingOf(item),
      0,
    );
    const issued = bookings.reduce((sum, booking) => sum - booking.quantity, 0);
    const closed = issued === reserved;
    if (closed) {
      await close(tx, input, ReservationStatus.FULFILLED);
    }
    return { bookings, closed };
  });
}

/**
 * Ends the reservation without issuing what is left, which frees it again.
 * It counts as issued if part of it was handed out, else as cancelled.
 */
export function endReservation(db: Db, input: { id: number; userId: number }) {
  return inTransaction(db, async (tx) => {
    await lockOpen(tx, input.id);
    const issued = await tx.reservationItem.count({
      where: { reservationId: input.id, issued: { gt: 0 } },
    });
    const status =
      issued > 0 ? ReservationStatus.FULFILLED : ReservationStatus.CANCELLED;
    await close(tx, input, status);
    return status;
  });
}

function close(
  tx: Tx,
  { id, userId }: { id: number; userId: number },
  status: ReservationStatus,
) {
  return tx.reservation.update({
    where: { id },
    data: { status, closedAt: new Date(), closedById: userId },
  });
}

/**
 * Sets the reserved pieces of an article; 0 removes it. What was already
 * issued cannot be taken back this way.
 */
export function setReservationItem(
  db: Db,
  { reservationId, articleId, quantity }: Line & { reservationId: number },
) {
  return inTransaction(db, async (tx) => {
    await lockOpen(tx, reservationId);
    const where = { reservationId_articleId: { reservationId, articleId } };
    const existing = await tx.reservationItem.findUnique({
      where,
      select: { issued: true },
    });
    if (existing && quantity < existing.issued) {
      throw inventoryError(INVENTORY_ERRORS.RESERVATION_ISSUED);
    }
    if (quantity === 0) {
      await tx.reservationItem.deleteMany({
        where: { reservationId, articleId },
      });
      return;
    }
    const article = await tx.article.count({ where: { id: articleId } });
    if (!article) throw new TRPCError({ code: "NOT_FOUND" });
    await tx.reservationItem.upsert({
      where,
      create: { reservationId, articleId, quantity },
      update: { quantity },
    });
  });
}
