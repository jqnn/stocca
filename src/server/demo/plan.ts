/**
 * Turns the demo data set (`data.ts`) into database rows, without touching
 * the database: the booking journal is generated here, so it can be tested.
 */
import { randomUUID } from "node:crypto";
import type { BookingType, Prisma, WarehouseRole } from "@prisma/client";
import { articleCode } from "../../lib/article-code";
import type { DemoLocale } from "./config";
import {
  DEMO_ARTICLES,
  DEMO_CATEGORIES,
  DEMO_KITS,
  DEMO_RESERVATIONS,
  DEMO_STOCKTAKES,
  DEMO_TICKET_URL,
  DEMO_TRANSFERS,
  DEMO_USERS,
  DEMO_WAREHOUSES,
  DEMO_WITHDRAWAL_NOTES,
  type DemoArticle,
  type DemoStock,
  type DemoText,
  type DemoUserKey,
  type DemoWarehouseKey,
} from "./data";

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

/** Withdrawal sizes, used in turn. */
const CHUNKS: readonly number[] = [1, 2, 1, 3, 1, 2, 1, 1];
const METER_CHUNKS: readonly number[] = [3, 5, 10, 2, 6];

/** ID of the local auth method every demo user signs in with. */
export const DEMO_AUTH_METHOD_ID = 1;

export type DemoPlan = {
  users: Prisma.UserCreateManyInput[];
  /** Warehouse preselected in the scan view, set once the warehouses exist. */
  activeWarehouses: { userId: number; warehouseId: number }[];
  warehouses: Prisma.WarehouseCreateManyInput[];
  members: Prisma.WarehouseMemberCreateManyInput[];
  categories: Prisma.CategoryCreateManyInput[];
  articles: Prisma.ArticleCreateManyInput[];
  stocks: Prisma.StockCreateManyInput[];
  /** In journal order; a reversal always comes after the booking it undoes. */
  bookings: (Prisma.BookingCreateManyInput & { id: number; createdAt: Date })[];
  kits: Prisma.KitCreateManyInput[];
  kitItems: Prisma.KitItemCreateManyInput[];
  reservations: Prisma.ReservationCreateManyInput[];
  reservationItems: Prisma.ReservationItemCreateManyInput[];
  stocktakes: Prisma.StocktakeCreateManyInput[];
  stocktakeItems: Prisma.StocktakeItemCreateManyInput[];
  /** Settings that differ from their defaults. */
  settings: Prisma.SettingCreateManyInput[];
};

type Event = {
  time: number;
  type: BookingType;
  articleId: number;
  warehouseId: number;
  quantity: number;
  userId: number;
  comment: string | null;
  /** The event a REVERSAL undoes. */
  reverses?: Event;
  /** What else the booking refers to. */
  refs?: Pick<
    Prisma.BookingCreateManyInput,
    | "transferId"
    | "recipientName"
    | "ticket"
    | "reservationId"
    | "stocktakeId"
    | "orderedAt"
    | "orderedQuantity"
    | "orderedById"
  >;
};

function indexOf<T extends { key: string }>(
  list: readonly T[],
  key: string,
  kind: string,
) {
  const index = list.findIndex((item) => item.key === key);
  if (index < 0) throw new Error(`Unknown demo ${kind} "${key}".`);
  return index;
}

export function planDemoData({
  locale,
  now: nowDate = new Date(),
  barcodePrefix,
}: {
  locale: DemoLocale;
  now?: Date;
  barcodePrefix: string;
}): DemoPlan {
  const now = nowDate.getTime();
  const lang = locale === "de-DE" ? 1 : 0;
  const text = (value: DemoText | string) =>
    typeof value === "string" ? value : value[lang];

  /**
   * `days` before today at the given local time, but never in the future:
   * the bookings of today end a few minutes ago.
   */
  const at = (days: number, hour: number, minute = 0) => {
    const date = new Date(now - days * DAY);
    date.setHours(hour, minute, 0, 0);
    return Math.min(date.getTime(), now - (5 + (minute % 30)) * MINUTE);
  };

  const userId = (key: DemoUserKey) => indexOf(DEMO_USERS, key, "user") + 1;
  const warehouseId = (key: DemoWarehouseKey) =>
    indexOf(DEMO_WAREHOUSES, key, "warehouse") + 1;
  const articleId = (key: string) => indexOf(DEMO_ARTICLES, key, "article") + 1;

  /** Members who may book in a warehouse; the first one is in charge. */
  const bookers = (key: DemoWarehouseKey) => {
    const warehouse = DEMO_WAREHOUSES[warehouseId(key) - 1]!;
    const members = [...warehouse.members]
      .filter((member) => member.role !== "READER")
      .sort((a, b) => rank(b.role) - rank(a.role))
      .map((member) => userId(member.user));
    return members.length > 0 ? members : [userId("admin")];
  };

  const users = DEMO_USERS.map((user, index) => ({
    id: index + 1,
    userName: user.userName,
    displayName: text(user.displayName),
    role: user.role,
    email: user.email,
    authMethodId: DEMO_AUTH_METHOD_ID,
    createdAt: new Date(at(120 - index * 10, 9)),
  }));

  const activeWarehouses = [
    { userId: userId("demo"), warehouseId: warehouseId("main") },
    { userId: userId("lena"), warehouseId: warehouseId("main") },
    { userId: userId("tobias"), warehouseId: warehouseId("branch") },
  ];

  const warehouses = DEMO_WAREHOUSES.map((warehouse, index) => ({
    id: index + 1,
    name: text(warehouse.name),
    description: text(warehouse.description),
    archived: warehouse.archived ?? false,
    createdById: userId(warehouse.createdBy),
    createdAt: new Date(at(110 - index * 5, 10)),
  }));

  const members = DEMO_WAREHOUSES.flatMap((warehouse, index) =>
    warehouse.members.map((member, order) => ({
      warehouseId: index + 1,
      userId: userId(member.user),
      role: member.role,
      createdAt: new Date(at(100 - index * 5 - order, 11)),
    })),
  );

  const categories = DEMO_CATEGORIES.map((category, index) => ({
    id: index + 1,
    name: text(category.name),
    createdAt: new Date(at(100, 12, index)),
  }));

  /** Day the article was created and its stock counted. */
  const startOf = (articleIndex: number) => 70 - articleIndex * 2;

  const articles = DEMO_ARTICLES.map((article, index) => {
    const createdAt = new Date(at(startOf(index), 9, index));
    return {
      id: index + 1,
      code: articleCode(barcodePrefix, index + 1),
      name: text(article.name),
      categoryId: indexOf(DEMO_CATEGORIES, article.category, "category") + 1,
      unit: article.unit,
      description: article.description ? text(article.description) : null,
      manufacturer: article.manufacturer ?? null,
      manufacturerNumber: article.manufacturerNumber ?? null,
      supplier: article.supplier ?? null,
      orderUrl: article.orderUrl ?? null,
      compatibleWith: article.compatibleWith?.join("\n") ?? null,
      active: article.active ?? true,
      labelPrinted: article.labelPrinted ?? true,
      createdById: userId(article.createdBy),
      createdAt,
      updatedAt: createdAt,
    };
  });

  const events: Event[] = [];

  for (const transfer of DEMO_TRANSFERS) {
    const time = at(transfer.daysAgo, 10, 15);
    const base = {
      time,
      articleId: articleId(transfer.article),
      userId: userId(transfer.by),
      comment: null,
      refs: { transferId: randomUUID() },
    };
    events.push(
      {
        ...base,
        type: "TRANSFER_OUT",
        warehouseId: warehouseId(transfer.from),
        quantity: -transfer.quantity,
      },
      {
        ...base,
        type: "TRANSFER_IN",
        warehouseId: warehouseId(transfer.to),
        quantity: transfer.quantity,
      },
    );
  }

  const reservations = DEMO_RESERVATIONS.map((reservation, index) => {
    const due = new Date(now + reservation.dueInDays * DAY);
    return {
      id: index + 1,
      warehouseId: warehouseId(reservation.warehouse),
      title: text(reservation.title),
      recipientName: text(reservation.recipient),
      ticket: reservation.ticket,
      // a calendar day (DATE column)
      dueDate: new Date(
        Date.UTC(due.getFullYear(), due.getMonth(), due.getDate()),
      ),
      createdById: userId(reservation.createdBy),
      createdAt: new Date(at(2, 9, index)),
    };
  });
  const reservationItems = DEMO_RESERVATIONS.flatMap((reservation, index) =>
    reservation.items.map((item) => ({
      reservationId: index + 1,
      articleId: articleId(item.article),
      quantity: item.quantity,
      issued: item.issued ?? 0,
    })),
  );
  DEMO_RESERVATIONS.forEach((reservation, index) => {
    const { id, warehouseId, title, recipientName, ticket } =
      reservations[index]!;
    for (const item of reservation.items) {
      if (!item.issued) continue;
      events.push({
        time: at(1, 15, 20),
        type: "WITHDRAWAL",
        articleId: articleId(item.article),
        warehouseId,
        quantity: -item.issued,
        userId: userId(reservation.issuedBy ?? reservation.createdBy),
        comment: title,
        refs: { reservationId: id, recipientName, ticket },
      });
    }
  });

  const stocktakes = DEMO_STOCKTAKES.map((stocktake, index) => ({
    id: index + 1,
    warehouseId: warehouseId(stocktake.warehouse),
    status: "COMPLETED" as const,
    comment: text(stocktake.comment),
    blind: stocktake.blind,
    createdById: userId(stocktake.managedBy),
    createdAt: new Date(at(stocktake.daysAgo, 13, 45)),
    closedById: userId(stocktake.managedBy),
    closedAt: new Date(at(stocktake.daysAgo, 15, 30)),
  }));
  DEMO_STOCKTAKES.forEach((stocktake, index) => {
    const { id, warehouseId, comment, closedAt } = stocktakes[index]!;
    for (const [article, difference] of Object.entries(stocktake.differences)) {
      events.push({
        time: closedAt.getTime(),
        type: "ADJUSTMENT",
        articleId: articleId(article),
        warehouseId,
        quantity: difference,
        userId: userId(stocktake.managedBy),
        comment,
        refs: { stocktakeId: id },
      });
    }
  });

  /** Sum of the events of one stock, optionally only of those before `time`. */
  const change = (
    stock: { articleId: number; warehouseId: number },
    time = Infinity,
  ) =>
    events
      .filter(
        (event) =>
          event.articleId === stock.articleId &&
          event.warehouseId === stock.warehouseId &&
          event.time < time,
      )
      .reduce((sum, event) => sum + event.quantity, 0);

  const stocks = DEMO_ARTICLES.flatMap((article, a) =>
    article.stocks.map((stock, s) => {
      const id = {
        articleId: a + 1,
        warehouseId: warehouseId(stock.warehouse),
      };
      const order = {
        orderedQuantity: stock.ordered?.quantity ?? null,
        orderedAt: stock.ordered
          ? new Date(at(stock.ordered.daysAgo, 10, 30))
          : null,
        orderedById: stock.ordered ? userId(stock.ordered.by) : null,
      };
      events.push(
        ...stockEvents(article, stock, {
          ...id,
          start: startOf(a),
          seed: a * 3 + s,
          at,
          text,
          bookers: bookers(stock.warehouse),
          order,
          // transfers, reservations and stocktakes
          otherChanges: change(id),
        }),
      );
      return {
        ...id,
        quantity: stock.final,
        minQuantity: stock.min ?? 0,
        // order up to twice the minimum
        targetQuantity: (stock.min ?? 0) * 2,
        location: stock.location ? text(stock.location) : null,
        ...order,
      };
    }),
  );

  // journal order; the sort is stable, so equal times keep their order
  events.sort((a, b) => a.time - b.time);
  const ids = new Map(events.map((event, index) => [event, index + 1]));
  const running = new Map<string, number>();
  const bookings = events.map((event) => {
    const key = `${event.articleId}:${event.warehouseId}`;
    const stockAfter = (running.get(key) ?? 0) + event.quantity;
    running.set(key, stockAfter);
    return {
      id: ids.get(event)!,
      type: event.type,
      articleId: event.articleId,
      warehouseId: event.warehouseId,
      quantity: event.quantity,
      stockAfter,
      comment: event.comment,
      userId: event.userId,
      createdAt: new Date(event.time),
      reversalOfId: event.reverses ? ids.get(event.reverses)! : null,
      ...event.refs,
    };
  });

  for (const stock of stocks) {
    const journal = running.get(`${stock.articleId}:${stock.warehouseId}`);
    if ((journal ?? 0) !== stock.quantity) {
      throw new Error(
        `Demo stock of article ${stock.articleId} in warehouse ${stock.warehouseId} does not add up.`,
      );
    }
  }

  // everything the warehouse holds, one article after the other
  const stocktakeItems = DEMO_STOCKTAKES.flatMap((stocktake, index) =>
    stocks
      .filter((stock) => stock.warehouseId === stocktakes[index]!.warehouseId)
      .map((stock, i) => {
        const countedAt = at(stocktake.daysAgo, 14, i * 3);
        const stockAtCount = change(stock, countedAt);
        const { key } = DEMO_ARTICLES[stock.articleId - 1]!;
        return {
          stocktakeId: stocktakes[index]!.id,
          articleId: stock.articleId,
          counted: stockAtCount + (stocktake.differences[key] ?? 0),
          stockAtCount,
          countedById: userId(
            stocktake.countedBy[i % stocktake.countedBy.length]!,
          ),
          updatedAt: new Date(countedAt),
        };
      }),
  );

  const kits = DEMO_KITS.map((kit, index) => ({
    id: index + 1,
    code: `SET-${String(index + 1).padStart(5, "0")}`,
    name: text(kit.name),
    description: text(kit.description),
    createdById: userId(kit.createdBy),
    createdAt: new Date(at(30, 14, index)),
  }));
  const kitItems = DEMO_KITS.flatMap((kit, index) =>
    kit.items.map((item) => ({
      kitId: index + 1,
      articleId: articleId(item.article),
      quantity: item.quantity,
    })),
  );

  return {
    users,
    activeWarehouses,
    warehouses,
    members,
    categories,
    articles,
    stocks,
    bookings,
    kits,
    kitItems,
    reservations,
    reservationItems,
    stocktakes,
    stocktakeItems,
    settings: [{ key: "ticketUrlTemplate", value: DEMO_TICKET_URL }],
  };
}

function rank(role: WarehouseRole) {
  return role === "MANAGER" ? 2 : role === "STAFF" ? 1 : 0;
}

/**
 * The bookings of one stock: the initial count, receipts, a return, a
 * correction, a reversed mistake and the withdrawals that bring it down to
 * `final`.
 */
function stockEvents(
  article: DemoArticle,
  stock: DemoStock,
  context: {
    articleId: number;
    warehouseId: number;
    start: number;
    seed: number;
    at: (days: number, hour: number, minute?: number) => number;
    text: (value: DemoText) => string;
    /** Users who may book here; the first one is in charge. */
    bookers: number[];
    /** The pending order of the stock. */
    order: {
      orderedQuantity: number | null;
      orderedAt: Date | null;
      orderedById: number | null;
    };
    /** Change of the stock by bookings that are planned elsewhere. */
    otherChanges: number;
  },
): Event[] {
  const { at, text, bookers, seed, start } = context;
  const base = {
    articleId: context.articleId,
    warehouseId: context.warehouseId,
    comment: null,
  };
  const manager = bookers[0]!;
  const events: Event[] = [];

  if (stock.initial > 0) {
    events.push({
      ...base,
      time: at(start, 9, 30 + (seed % 20)),
      type: "INITIAL",
      quantity: stock.initial,
      userId: manager,
    });
  }
  for (const receipt of stock.receipts ?? []) {
    events.push({
      ...base,
      time: at(receipt.daysAgo, 11, seed % 60),
      type: "RECEIPT",
      quantity: receipt.quantity,
      userId: manager,
      // the booking keeps what it settled of the order
      refs: receipt.ofOrder
        ? { ...context.order, orderedQuantity: receipt.quantity }
        : undefined,
    });
  }
  if (stock.returned) {
    events.push({
      ...base,
      time: at(stock.returned.daysAgo, 13, 10),
      type: "RETURN",
      quantity: stock.returned.quantity,
      userId: manager,
      comment: text(stock.returned.comment),
      refs: {
        recipientName: text(stock.returned.from),
        ticket: stock.returned.ticket,
      },
    });
  }
  if (stock.adjustment) {
    events.push({
      ...base,
      time: at(stock.adjustment.daysAgo, 16),
      type: "ADJUSTMENT",
      quantity: stock.adjustment.delta,
      userId: manager,
      comment: text(stock.adjustment.comment),
    });
  }
  if (stock.reversed) {
    const user = bookers[bookers.length - 1]!;
    const mistake: Event = {
      ...base,
      time: at(stock.reversed.daysAgo, 14),
      type: "WITHDRAWAL",
      quantity: -stock.reversed.quantity,
      userId: user,
    };
    events.push(mistake, {
      ...base,
      time: at(stock.reversed.daysAgo, 14, 4),
      type: "REVERSAL",
      quantity: stock.reversed.quantity,
      userId: user,
      comment: text(stock.reversed.comment),
      reverses: mistake,
    });
  }

  let remaining =
    events.reduce((sum, event) => sum + event.quantity, 0) +
    context.otherChanges -
    stock.final;
  if (remaining < 0) {
    throw new Error(
      `Demo stock of "${article.key}" in "${stock.warehouse}" ends above its bookings.`,
    );
  }

  const chunks = article.unit === "METER" ? METER_CHUNKS : CHUNKS;
  const sizes: number[] = [];
  for (let i = 0; remaining > 0; i++) {
    const size = Math.min(chunks[(i + seed) % chunks.length]!, remaining);
    sizes.push(size);
    remaining -= size;
  }

  // spread from the day after the count until today
  sizes.forEach((size, i) => {
    const days = Math.round(
      ((start - 1) * (sizes.length - 1 - i)) / sizes.length,
    );
    const turn = i + seed;
    const note =
      turn % 3 === 0
        ? DEMO_WITHDRAWAL_NOTES[(turn / 3) % DEMO_WITHDRAWAL_NOTES.length]!
        : {};
    events.push({
      ...base,
      time: at(days, 8 + ((i * 5 + seed) % 9), (i * 17 + seed * 7) % 60),
      type: "WITHDRAWAL",
      quantity: -size,
      userId: bookers[turn % bookers.length]!,
      comment: note.comment ? text(note.comment) : null,
      refs: {
        recipientName: note.recipient ? text(note.recipient) : null,
        ticket: note.ticket ?? null,
      },
    });
  });

  return events;
}
