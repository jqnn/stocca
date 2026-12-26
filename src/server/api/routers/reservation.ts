import { type Prisma, ReservationStatus, WarehouseRole } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import {
  assertWarehouseRole,
  createTRPCRouter,
  protectedProcedure,
  publicUserSelect,
  type TRPCContext,
} from "~/server/api/trpc";
import {
  addKitToReservationInput,
  createReservationInput,
  fulfillReservationInput,
  idInput,
  reservationListInput,
  setReservationItemInput,
  updateReservationInput,
} from "~/lib/validators";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import {
  endReservation,
  fulfillReservation,
  loadReserved,
  openReservation,
  remainingOf,
  setReservationItem,
} from "~/server/reservations";
import { emitBookingEvents, emitEvent } from "~/server/webhooks";

type Db = TRPCContext["db"];

const reservationInclude = {
  warehouse: { select: { id: true, name: true } },
  recipientUser: { select: publicUserSelect },
  createdBy: { select: publicUserSelect },
  closedBy: { select: publicUserSelect },
} satisfies Prisma.ReservationInclude;

/** "YYYY-MM-DD" as a date column value (midnight UTC). */
function dueDateOf(value: string | null) {
  return value ? new Date(`${value}T00:00:00Z`) : null;
}

/** Recipient columns: a user (that must exist) or free text. */
async function recipientOf(
  db: Db,
  input: {
    recipientUserId: number | null;
    recipientName: string | null;
    ticket: string | null;
  },
) {
  if (input.recipientUserId !== null) {
    const user = await db.user.findUnique({
      where: { id: input.recipientUserId },
      select: { id: true },
    });
    if (!user) throw new TRPCError({ code: "BAD_REQUEST" });
  }
  return {
    recipientUserId: input.recipientUserId,
    recipientName: input.recipientUserId === null ? input.recipientName : null,
    ticket: input.ticket,
  };
}

/** Adds pieces of articles to the reservation (on top of existing ones). */
async function addItems(
  db: Db,
  reservationId: number,
  lines: { articleId: number; quantity: number }[],
) {
  const merged = new Map<number, number>();
  for (const line of lines) {
    merged.set(
      line.articleId,
      (merged.get(line.articleId) ?? 0) + line.quantity,
    );
  }
  const ids = [...merged.keys()];
  const found = await db.article.count({ where: { id: { in: ids } } });
  if (found !== ids.length) throw new TRPCError({ code: "NOT_FOUND" });
  for (const [articleId, quantity] of merged) {
    await db.reservationItem.upsert({
      where: { reservationId_articleId: { reservationId, articleId } },
      create: { reservationId, articleId, quantity },
      update: { quantity: { increment: quantity } },
    });
  }
}

/** The article lines of `quantity` kits. */
async function kitArticleLines(
  db: Db,
  kits: { kitId: number; quantity: number }[],
) {
  const lines: { articleId: number; quantity: number }[] = [];
  for (const entry of kits) {
    const kit = await db.kit.findUnique({
      where: { id: entry.kitId },
      select: { items: { select: { articleId: true, quantity: true } } },
    });
    if (!kit) throw new TRPCError({ code: "NOT_FOUND" });
    if (kit.items.length === 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: INVENTORY_ERRORS.KIT_EMPTY,
      });
    }
    for (const item of kit.items) {
      lines.push({
        articleId: item.articleId,
        quantity: item.quantity * entry.quantity,
      });
    }
  }
  return lines;
}

/** Throws unless the caller may book in the reservation's warehouse. */
async function openForStaff(
  ctx: Parameters<typeof assertWarehouseRole>[0],
  id: number,
) {
  const reservation = await openReservation(ctx.db, id);
  await assertWarehouseRole(ctx, reservation.warehouseId, WarehouseRole.STAFF);
  return reservation;
}

export const reservationRouter = createTRPCRouter({
  list: protectedProcedure
    .input(reservationListInput)
    .query(async ({ ctx, input }) => {
      const role = await assertWarehouseRole(
        ctx,
        input.warehouseId,
        WarehouseRole.READER,
      );
      const rows = await ctx.db.reservation.findMany({
        where: {
          warehouseId: input.warehouseId,
          ...(input.status === "open" && { status: ReservationStatus.OPEN }),
        },
        orderBy: [{ status: "asc" }, { dueDate: "asc" }, { id: "desc" }],
        take: 200,
        include: {
          ...reservationInclude,
          _count: { select: { items: true } },
          items: { select: { quantity: true, issued: true } },
        },
      });
      return {
        role,
        rows: rows.map(({ items, ...row }) => ({
          ...row,
          pieces: items.reduce((sum, item) => sum + item.quantity, 0),
          /** Part of the pieces that was already handed out. */
          issued: items.reduce((sum, item) => sum + item.issued, 0),
        })),
      };
    }),

  /**
   * The reservation with its articles, their stock in the warehouse and
   * what is available for this reservation (stock minus other open
   * reservations).
   */
  get: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const reservation = await ctx.db.reservation.findUnique({
      where: { id: input.id },
      include: {
        ...reservationInclude,
        _count: { select: { bookings: true } },
        items: {
          select: {
            quantity: true,
            issued: true,
            article: {
              select: {
                id: true,
                code: true,
                name: true,
                unit: true,
                active: true,
              },
            },
          },
          orderBy: { article: { name: "asc" } },
        },
      },
    });
    if (!reservation) throw new TRPCError({ code: "NOT_FOUND" });
    const role = await assertWarehouseRole(
      ctx,
      reservation.warehouseId,
      WarehouseRole.READER,
    );
    const articleIds = reservation.items.map((item) => item.article.id);
    const [stocks, reserved] = await Promise.all([
      ctx.db.stock.findMany({
        where: {
          warehouseId: reservation.warehouseId,
          articleId: { in: articleIds },
        },
        select: { articleId: true, quantity: true, location: true },
      }),
      loadReserved(ctx.db, {
        warehouseId: reservation.warehouseId,
        articleIds,
      }),
    ]);
    const open = reservation.status === ReservationStatus.OPEN;
    const { _count, ...fields } = reservation;
    return {
      ...fields,
      role,
      hasBookings: _count.bookings > 0,
      canEdit: open && hasWarehouseRole(role, WarehouseRole.STAFF),
      items: reservation.items.map((item) => {
        const stock = stocks.find((row) => row.articleId === item.article.id);
        const quantity = stock?.quantity ?? 0;
        // other open reservations of the article in this warehouse
        const others =
          reserved.of(item.article.id, reservation.warehouseId) -
          (open ? remainingOf(item) : 0);
        return {
          ...item,
          stock: quantity,
          location: stock?.location ?? null,
          available: quantity - others,
        };
      }),
    };
  }),

  create: protectedProcedure
    .input(createReservationInput)
    .mutation(async ({ ctx, input }) => {
      await assertWarehouseRole(ctx, input.warehouseId, WarehouseRole.STAFF);
      const warehouse = await ctx.db.warehouse.findUnique({
        where: { id: input.warehouseId },
        select: { archived: true },
      });
      if (warehouse?.archived) {
        throw new TRPCError({
          code: "CONFLICT",
          message: INVENTORY_ERRORS.WAREHOUSE_ARCHIVED,
        });
      }
      const recipient = await recipientOf(ctx.db, input);
      const kitLines = await kitArticleLines(ctx.db, input.kits);
      const reservation = await ctx.db.$transaction(async (tx) => {
        const created = await tx.reservation.create({
          data: {
            warehouseId: input.warehouseId,
            title: input.title,
            ...recipient,
            dueDate: dueDateOf(input.dueDate),
            comment: input.comment,
            createdById: ctx.user.id,
          },
          select: { id: true, warehouseId: true, title: true },
        });
        const lines = [...input.items, ...kitLines];
        if (lines.length > 0) {
          await addItems(tx as unknown as Db, created.id, lines);
        }
        return created;
      });
      emitEvent(ctx.db, "reservation.created", {
        reservationId: reservation.id,
        warehouseId: reservation.warehouseId,
        title: reservation.title,
      });
      return reservation;
    }),

  update: protectedProcedure
    .input(updateReservationInput)
    .mutation(async ({ ctx, input }) => {
      await openForStaff(ctx, input.id);
      const recipient = await recipientOf(ctx.db, input);
      const dueDate = dueDateOf(input.dueDate);
      const before = await ctx.db.reservation.findUniqueOrThrow({
        where: { id: input.id },
        select: { dueDate: true },
      });
      const moved = before.dueDate?.getTime() !== dueDate?.getTime();
      return ctx.db.reservation.update({
        where: { id: input.id },
        data: {
          title: input.title,
          ...recipient,
          dueDate,
          comment: input.comment,
          // the new day gets its own reminder
          ...(moved && { remindedAt: null }),
        },
        select: { id: true },
      });
    }),

  /** Sets the reserved pieces of an article; 0 removes it. */
  setItem: protectedProcedure
    .input(setReservationItemInput)
    .mutation(async ({ ctx, input }) => {
      await openForStaff(ctx, input.reservationId);
      await setReservationItem(ctx.db, input);
      return { ok: true };
    }),

  /** Adds the articles of a kit. */
  addKit: protectedProcedure
    .input(addKitToReservationInput)
    .mutation(async ({ ctx, input }) => {
      await openForStaff(ctx, input.reservationId);
      const lines = await kitArticleLines(ctx.db, [input]);
      await addItems(ctx.db, input.reservationId, lines);
      return { ok: true };
    }),

  /**
   * Books articles as withdrawals to the recipient: the given pieces, or
   * everything that is left. The last part closes the reservation.
   */
  fulfill: protectedProcedure
    .input(fulfillReservationInput)
    .mutation(async ({ ctx, input }) => {
      const reservation = await openForStaff(ctx, input.id);
      const { bookings, closed } = await fulfillReservation(ctx.db, {
        ...input,
        userId: ctx.user.id,
      });
      emitBookingEvents(ctx.db, bookings);
      if (closed) await emitFulfilled(ctx.db, reservation);
      return { bookings: bookings.length, closed };
    }),

  /** Ends the reservation and frees what was not issued. */
  cancel: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const reservation = await openForStaff(ctx, input.id);
    const status = await endReservation(ctx.db, {
      id: input.id,
      userId: ctx.user.id,
    });
    if (status === ReservationStatus.FULFILLED) {
      await emitFulfilled(ctx.db, reservation);
    } else {
      emitEvent(ctx.db, "reservation.cancelled", {
        reservationId: input.id,
        warehouseId: reservation.warehouseId,
        title: reservation.title,
      });
    }
    return { ok: true, status };
  }),
});

/** Reports the closed reservation with the bookings of all its parts. */
async function emitFulfilled(
  db: Db,
  reservation: { id: number; warehouseId: number; title: string },
) {
  const bookings = await db.booking.findMany({
    where: { reservationId: reservation.id },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  emitEvent(db, "reservation.fulfilled", {
    reservationId: reservation.id,
    warehouseId: reservation.warehouseId,
    title: reservation.title,
    bookings: bookings.map((booking) => booking.id),
  });
}
