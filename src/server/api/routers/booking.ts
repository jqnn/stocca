import { BookingType, type Prisma, WarehouseRole } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  assertWarehouseRole,
  createTRPCRouter,
  getWarehouseRole,
  getWarehouseRoles,
  hasWarehouseRole,
  protectedProcedure,
  publicUserSelect,
  roleIn,
  type TRPCContext,
} from "~/server/api/trpc";
import {
  adjustInput,
  bookInput,
  id,
  journalInput,
  recipientSearchInput,
  reverseInput,
  transferInput,
} from "~/lib/validators";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { getSettings } from "~/server/settings";
import {
  adjust,
  book,
  canStillUndo,
  reversalDenial,
  reverse,
  transfer,
} from "~/server/bookings";
import { loadReorderList } from "~/server/stock-queries";
import { loadReserved } from "~/server/reservations";
import { emitBookingEvents } from "~/server/webhooks";

/** Journal rows: the booking with article, warehouse and user. */
export const journalSelect = {
  id: true,
  type: true,
  quantity: true,
  stockAfter: true,
  comment: true,
  createdAt: true,
  transferId: true,
  userId: true,
  reversalOfId: true,
  reversedBy: { select: { id: true } },
  article: { select: { id: true, code: true, name: true, unit: true } },
  warehouse: { select: { id: true, name: true } },
  user: { select: publicUserSelect },
  recipientUser: { select: publicUserSelect },
  recipientName: true,
  ticket: true,
} satisfies Prisma.BookingSelect;

/** Start of a local calendar day ("YYYY-MM-DD"). */
function localDay(value: string, plusDays = 0) {
  const [year, month, day] = value.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(year, month - 1, day + plusDays);
}

type JournalFilter = z.output<typeof journalInput>;

/**
 * Filter of the journal. Recipients are looked up first: joining the user
 * table to every booking of a search is several times slower.
 */
export async function journalWhere(
  db: Pick<TRPCContext["db"], "user">,
  input: JournalFilter,
): Promise<Prisma.BookingWhereInput> {
  const recipients = input.search
    ? await db.user.findMany({
        where: {
          OR: [
            { userName: { contains: input.search } },
            { displayName: { contains: input.search } },
          ],
        },
        select: { id: true },
      })
    : [];
  return {
    ...(input.warehouseId && { warehouseId: input.warehouseId }),
    ...(input.articleId && { articleId: input.articleId }),
    ...(input.userId && { userId: input.userId }),
    ...(input.type && { type: input.type }),
    ...(input.stocktakeId && { stocktakeId: input.stocktakeId }),
    ...(input.reservationId && { reservationId: input.reservationId }),
    ...(input.search && {
      OR: [
        { ticket: { contains: input.search } },
        { recipientName: { contains: input.search } },
        { comment: { contains: input.search } },
        ...(recipients.length > 0
          ? [{ recipientUserId: { in: recipients.map((user) => user.id) } }]
          : []),
      ],
    }),
    ...((input.from ?? input.to) && {
      createdAt: {
        ...(input.from && { gte: localDay(input.from) }),
        ...(input.to && { lt: localDay(input.to, 1) }),
      },
    }),
  };
}

/** Newest first, in the order of the `(…, createdAt)` indexes. */
const NEWEST_FIRST = [
  { createdAt: "desc" },
  { id: "desc" },
] satisfies Prisma.BookingOrderByWithRelationInput[];

/**
 * A search without any other filter has to read the bookings themselves,
 * which is fastest in the order they are stored in.
 */
function readsWholeJournal({
  search,
  cursor: _cursor,
  limit: _limit,
  ...filters
}: JournalFilter) {
  return Boolean(search) && !Object.values(filters).some(Boolean);
}

export function journalOrder(
  input: JournalFilter,
): Prisma.BookingOrderByWithRelationInput[] {
  return readsWholeJournal(input) ? [{ id: "desc" }] : NEWEST_FIRST;
}

/** Bookings after the one with the id `input.cursor`, in `journalOrder`. */
async function journalAfter(
  db: Pick<TRPCContext["db"], "booking">,
  input: JournalFilter,
): Promise<Prisma.BookingWhereInput> {
  if (!input.cursor) return {};
  const last = readsWholeJournal(input)
    ? null
    : await db.booking.findUnique({
        where: { id: input.cursor },
        select: { createdAt: true },
      });
  if (!last) return { id: { lt: input.cursor } };
  return {
    // the first condition is redundant, but lets the index find the start
    createdAt: { lte: last.createdAt },
    OR: [{ createdAt: { lt: last.createdAt } }, { id: { lt: input.cursor } }],
  };
}

export const bookingRouter = createTRPCRouter({
  /** Withdrawal, receipt or initial stock (STAFF and above). */
  book: protectedProcedure.input(bookInput).mutation(async ({ ctx, input }) => {
    const role = await assertWarehouseRole(
      ctx,
      input.warehouseId,
      WarehouseRole.STAFF,
    );
    const settings = await getSettings(ctx.db);
    const result = await book(ctx.db, { ...input, userId: ctx.user.id });
    emitBookingEvents(ctx.db, [result]);
    const reserved = await loadReserved(ctx.db, {
      warehouseId: input.warehouseId,
      articleIds: [input.articleId],
    });
    const reservedQuantity = reserved.of(input.articleId, input.warehouseId);
    return {
      ...result,
      reserved: reservedQuantity,
      /** The stock no longer covers the open reservations. */
      belowReserved:
        reservedQuantity > 0 && result.stockAfter < reservedQuantity,
      canUndo:
        role === WarehouseRole.MANAGER ||
        canStillUndo(result.createdAt, settings.reversalWindowMinutes),
      undoMinutes: settings.reversalWindowMinutes,
    };
  }),

  /** Moves stock between warehouses (STAFF in both). */
  transfer: protectedProcedure
    .input(transferInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(
        ctx,
        input.fromWarehouseId,
        WarehouseRole.STAFF,
      );
      await assertWarehouseRole(ctx, input.toWarehouseId, WarehouseRole.STAFF);
      const result = await transfer(ctx.db, { ...input, userId: ctx.user.id });
      emitBookingEvents(ctx.db, [result.out, result.in]);
      return result;
    }),

  /** Stocktaking / correction (managers, comment required). */
  adjust: protectedProcedure
    .input(adjustInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.MANAGER);
      const result = await adjust(ctx.db, { ...input, userId: ctx.user.id });
      emitBookingEvents(ctx.db, [result]);
      return result;
    }),

  /**
   * Undoes a booking with a counter-booking. Managers may reverse anything;
   * staff their own bookings within the reversal window.
   */
  reverse: protectedProcedure
    .input(reverseInput)
    .mutation(async ({ ctx, input }) => {
      const settings = await getSettings(ctx.db);
      const results = await reverse(
        ctx.db,
        { id: input.id, comment: input.comment, userId: ctx.user.id },
        async (targets) => {
          for (const target of targets) {
            const role = await getWarehouseRole(ctx, target.warehouseId);
            const denial = reversalDenial(
              {
                type: target.type,
                userId: target.userId,
                createdAt: target.createdAt,
                reversed: target.reversedBy !== null,
              },
              {
                userId: ctx.user.id,
                role,
                windowMinutes: settings.reversalWindowMinutes,
              },
            );
            if (denial === "FORBIDDEN") {
              throw new TRPCError({ code: "FORBIDDEN" });
            }
            if (denial) {
              throw new TRPCError({
                code: "CONFLICT",
                message: INVENTORY_ERRORS[denial],
              });
            }
          }
        },
      );
      emitBookingEvents(ctx.db, results);
      return results;
    }),

  /**
   * Recipient suggestions: active users and free-text names that earlier
   * withdrawals used.
   */
  recipients: protectedProcedure
    .input(recipientSearchInput)
    .query(async ({ ctx, input }) => {
      const [users, names] = await Promise.all([
        ctx.db.user.findMany({
          where: {
            active: true,
            OR: [
              { userName: { contains: input.query } },
              { displayName: { contains: input.query } },
            ],
          },
          select: publicUserSelect,
          orderBy: { userName: "asc" },
          take: 8,
        }),
        ctx.db.booking.groupBy({
          by: ["recipientName"],
          where: { recipientName: { contains: input.query } },
          orderBy: { _max: { id: "desc" } },
          take: 5,
        }),
      ]);
      return {
        users,
        names: names
          .map((row) => row.recipientName)
          .filter((name): name is string => name !== null),
      };
    }),

  /** Booking journal, newest first, with cursor paging. */
  journal: protectedProcedure
    .input(journalInput)
    .query(async ({ ctx, input }) => {
      const [where, after] = await Promise.all([
        journalWhere(ctx.db, input),
        journalAfter(ctx.db, input),
      ]);
      const [rows, roles, settings] = await Promise.all([
        ctx.db.booking.findMany({
          where: { AND: [where, after] },
          orderBy: journalOrder(input),
          take: input.limit + 1,
          select: journalSelect,
        }),
        getWarehouseRoles(ctx),
        getSettings(ctx.db),
      ]);
      const now = new Date();
      const page = rows.slice(0, input.limit);
      return {
        entries: page.map((row) => ({
          ...row,
          // a hint for the UI; `reverse` checks again (e.g. both transfer halves)
          canReverse:
            reversalDenial(
              {
                type: row.type,
                userId: row.userId,
                createdAt: row.createdAt,
                reversed: row.reversedBy !== null,
              },
              {
                userId: ctx.user.id,
                role: roleIn(roles, row.warehouse.id),
                windowMinutes: settings.reversalWindowMinutes,
                now,
              },
            ) === null,
        })),
        nextCursor:
          rows.length > input.limit ? (page.at(-1)?.id ?? null) : null,
      };
    }),

  /** Key figures and recent bookings of a warehouse for the dashboard. */
  summary: protectedProcedure
    .input(z.object({ warehouseId: id }))
    .query(async ({ ctx, input }) => {
      const role = await assertWarehouseRole(
        ctx,
        input.warehouseId,
        WarehouseRole.READER,
      );
      const where = {
        warehouseId: input.warehouseId,
        article: { active: true },
      };
      const [inStock, negative, reorder, recent, today] = await Promise.all([
        ctx.db.stock.count({ where: { ...where, quantity: { gt: 0 } } }),
        ctx.db.stock.count({ where: { ...where, quantity: { lt: 0 } } }),
        loadReorderList(ctx.db, input.warehouseId),
        ctx.db.booking.findMany({
          where: { warehouseId: input.warehouseId },
          orderBy: NEWEST_FIRST,
          take: 8,
          select: journalSelect,
        }),
        ctx.db.booking.groupBy({
          by: ["type"],
          where: {
            warehouseId: input.warehouseId,
            createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
          },
          _count: { _all: true },
        }),
      ]);
      const countOf = (type: BookingType) =>
        today.find((row) => row.type === type)?._count._all ?? 0;
      return {
        role,
        canBook: hasWarehouseRole(role, WarehouseRole.STAFF),
        inStock,
        negative,
        belowMinimum: reorder.filter((row) => !row.orderedAt).length,
        ordered: reorder.filter((row) => row.orderedAt).length,
        reorder: reorder.filter((row) => !row.orderedAt).slice(0, 6),
        withdrawalsToday: countOf(BookingType.WITHDRAWAL),
        receiptsToday: countOf(BookingType.RECEIPT),
        recent,
      };
    }),
});
