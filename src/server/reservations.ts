/**
 * Reservations set articles aside in a warehouse. While open, they lower the
 * available stock (stock on hand minus reserved), which the reorder list and
 * the scan view use. Issuing a reservation books its articles as
 * withdrawals to its recipient.
 */
import { BookingType, ReservationStatus } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import type { db as appDb } from "~/server/db";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import {
  assertBookable,
  inTransaction,
  post,
  type BookingResult,
  type Db,
} from "~/server/bookings";

type ReadDb = Pick<typeof appDb, "reservationItem">;

/**
 * Reserved pieces per article and warehouse, from open reservations.
 * Key: `${articleId}:${warehouseId}`.
 */
export async function loadReserved(
  db: ReadDb,
  where: { warehouseId?: number; articleIds?: number[] } = {},
) {
  const items = await db.reservationItem.findMany({
    where: {
      ...(where.articleIds && { articleId: { in: where.articleIds } }),
      reservation: {
        status: ReservationStatus.OPEN,
        ...(where.warehouseId && { warehouseId: where.warehouseId }),
      },
    },
    select: {
      articleId: true,
      quantity: true,
      reservation: { select: { warehouseId: true } },
    },
  });
  const reserved = new Map<string, number>();
  for (const item of items) {
    const key = reservedKey(item.articleId, item.reservation.warehouseId);
    reserved.set(key, (reserved.get(key) ?? 0) + item.quantity);
  }
  return {
    of: (articleId: number, warehouseId: number) =>
      reserved.get(reservedKey(articleId, warehouseId)) ?? 0,
  };
}

function reservedKey(articleId: number, warehouseId: number) {
  return `${articleId}:${warehouseId}`;
}

function closedError() {
  return new TRPCError({
    code: "CONFLICT",
    message: INVENTORY_ERRORS.RESERVATION_CLOSED,
  });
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

/**
 * Issues the reservation: books every article as a withdrawal to the
 * recipient (with the ticket) and closes it, in one transaction.
 */
export function fulfillReservation(
  db: Db,
  input: { id: number; comment: string | null; userId: number },
): Promise<BookingResult[]> {
  return inTransaction(db, async (tx) => {
    const closed = await tx.reservation.updateMany({
      where: { id: input.id, status: ReservationStatus.OPEN },
      data: {
        status: ReservationStatus.FULFILLED,
        closedAt: new Date(),
        closedById: input.userId,
      },
    });
    if (closed.count === 0) {
      const exists = await tx.reservation.count({ where: { id: input.id } });
      if (!exists) throw new TRPCError({ code: "NOT_FOUND" });
      throw closedError();
    }
    const reservation = await tx.reservation.findUniqueOrThrow({
      where: { id: input.id },
      select: {
        warehouseId: true,
        title: true,
        recipientUserId: true,
        recipientName: true,
        ticket: true,
        items: {
          select: { articleId: true, quantity: true },
          orderBy: { articleId: "asc" },
        },
      },
    });
    if (reservation.items.length === 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: INVENTORY_ERRORS.RESERVATION_EMPTY,
      });
    }

    const results: BookingResult[] = [];
    for (const item of reservation.items) {
      await assertBookable(tx, item.articleId, [reservation.warehouseId]);
      results.push(
        await post(tx, {
          type: BookingType.WITHDRAWAL,
          articleId: item.articleId,
          warehouseId: reservation.warehouseId,
          quantity: -item.quantity,
          comment: input.comment ?? reservation.title,
          userId: input.userId,
          reservationId: input.id,
          recipientUserId: reservation.recipientUserId,
          recipientName: reservation.recipientName,
          ticket: reservation.ticket,
        }),
      );
    }
    return results;
  });
}
