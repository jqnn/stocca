/**
 * Kits: several articles booked together with one scan. Booking a kit posts
 * one booking per article, all in one transaction and linked by `kitId`.
 */
import { BookingType } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import {
  assertBookable,
  inTransaction,
  post,
  resolveRecipient,
  signedQuantity,
  type BookingResult,
  type Db,
  type Recipient,
} from "~/server/bookings";

/** Barcode of a kit: "SET-" plus the zero-padded id. */
export const KIT_CODE_PREFIX = "SET-";

export function kitCode(id: number) {
  return `${KIT_CODE_PREFIX}${String(id).padStart(5, "0")}`;
}

export type KitLine = { articleId: number; quantity: number };

/** Pieces of each article needed for `count` kits. */
export function kitLines(items: KitLine[], count: number): KitLine[] {
  return [...items]
    .sort((a, b) => a.articleId - b.articleId)
    .map((item) => ({
      articleId: item.articleId,
      quantity: item.quantity * count,
    }));
}

/**
 * How many complete kits the stock allows: the smallest number over its
 * articles (never below 0).
 */
export function kitsAvailable(
  items: KitLine[],
  available: (articleId: number) => number,
) {
  if (items.length === 0) return 0;
  return Math.max(
    0,
    Math.min(
      ...items.map((item) =>
        Math.floor(available(item.articleId) / item.quantity),
      ),
    ),
  );
}

/** Withdraws, receives or takes back `quantity` kits in one transaction. */
export function bookKit(
  db: Db,
  input: {
    kitId: number;
    warehouseId: number;
    type:
      | typeof BookingType.WITHDRAWAL
      | typeof BookingType.RECEIPT
      | typeof BookingType.RETURN;
    quantity: number;
    comment?: string | null;
    userId: number;
  } & Partial<Recipient>,
): Promise<BookingResult[]> {
  return inTransaction(db, async (tx) => {
    const kit = await tx.kit.findUnique({
      where: { id: input.kitId },
      select: {
        active: true,
        items: { select: { articleId: true, quantity: true } },
      },
    });
    if (!kit) throw new TRPCError({ code: "NOT_FOUND" });
    if (!kit.active) {
      throw new TRPCError({
        code: "CONFLICT",
        message: INVENTORY_ERRORS.ARTICLE_INACTIVE,
      });
    }
    if (kit.items.length === 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: INVENTORY_ERRORS.KIT_EMPTY,
      });
    }
    const recipient =
      input.type === BookingType.RECEIPT
        ? { ticket: input.ticket ?? null }
        : await resolveRecipient(tx, input);

    const results: BookingResult[] = [];
    for (const line of kitLines(kit.items, input.quantity)) {
      await assertBookable(tx, line.articleId, [input.warehouseId]);
      results.push(
        await post(tx, {
          type: input.type,
          articleId: line.articleId,
          warehouseId: input.warehouseId,
          quantity: signedQuantity(input.type, line.quantity),
          comment: input.comment ?? null,
          userId: input.userId,
          kitId: input.kitId,
          ...recipient,
        }),
      );
    }
    return results;
  });
}
