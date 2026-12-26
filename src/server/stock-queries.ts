/**
 * Read models of the stock list and the reorder list, shared by the tRPC
 * routers, the CSV export and the low-stock email.
 */
import type { db as appDb } from "~/server/db";
import type { z } from "zod";
import type { Prisma } from "@prisma/client";
import type {
  stockAtInput,
  stockListInput,
  stockPageInput,
} from "~/lib/validators";
import {
  articleListSelect,
  articlesAfter,
  BY_NAME,
  searchWhere,
} from "~/server/api/routers/article";
import { publicUserSelect } from "~/server/api/trpc";
import {
  availableOf,
  needsReorder,
  reorderSuggestion,
  surplusOf,
} from "~/lib/reorder";
import { localDay } from "~/lib/local-day";
import { loadReserved, type Reserved } from "~/server/reservations";

type Db = Pick<typeof appDb, "article" | "stock" | "warehouse" | "reservation">;

export type StockCell = {
  quantity: number;
  /** Part of the quantity held by open reservations. */
  reserved: number;
  minQuantity: number;
  targetQuantity: number;
  location: string | null;
  ordered: boolean;
};

type StockFilter = z.output<typeof stockListInput>;

/** Stock on hand below its minimum, which the database can compare itself. */
export function belowOnHand(db: Pick<Db, "stock">) {
  return {
    minQuantity: { gt: 0 },
    quantity: { lt: db.stock.fields.minQuantity },
  } satisfies Prisma.StockWhereInput;
}

/**
 * Stock that is below its minimum only because part of it is reserved: the
 * rows `belowOnHand` misses.
 */
export async function belowThroughReservations(
  db: Pick<Db, "stock">,
  reserved: Reserved,
  where: Prisma.StockWhereInput = {},
) {
  if (reserved.articleIds.length === 0) return [];
  const stocks = await db.stock.findMany({
    where: {
      ...where,
      articleId: { in: reserved.articleIds },
      minQuantity: { gt: 0 },
      quantity: { gte: db.stock.fields.minQuantity },
    },
    select: {
      articleId: true,
      warehouseId: true,
      quantity: true,
      minQuantity: true,
      targetQuantity: true,
    },
  });
  return stocks.filter((stock) =>
    needsReorder({
      ...stock,
      reserved: reserved.of(stock.articleId, stock.warehouseId),
    }),
  );
}

async function filterWhere(
  db: Db,
  filter: StockFilter["filter"],
  warehouseIds: number[],
  reserved: Reserved,
): Promise<Prisma.ArticleWhereInput> {
  const some = (where: Prisma.StockWhereInput) => ({
    stocks: { some: { warehouseId: { in: warehouseIds }, ...where } },
  });
  switch (filter) {
    case "belowMinimum": {
      const more = await belowThroughReservations(db, reserved, {
        warehouseId: { in: warehouseIds },
      });
      return {
        active: true,
        OR: [
          some(belowOnHand(db)),
          { id: { in: more.map((stock) => stock.articleId) } },
        ],
      };
    }
    case "negative":
      return some({ quantity: { lt: 0 } });
    case "all":
      // deactivated articles only while they still have stock
      return { OR: [{ active: true }, some({ quantity: { not: 0 } })] };
  }
}

/** The whole stock list, for the CSV export and the REST API. */
export async function loadStockList(db: Db, input: StockFilter) {
  const { warehouses, rows } = await queryStock(db, input);
  return { warehouses, rows };
}

/** One page of the stock list, for the website. */
export function loadStockPage(db: Db, input: z.output<typeof stockPageInput>) {
  return queryStock(db, input, input);
}

async function queryStock(
  db: Db,
  input: StockFilter,
  page?: { cursor?: number | null; limit: number },
) {
  const warehouses = await db.warehouse.findMany({
    where: input.warehouseId ? { id: input.warehouseId } : { archived: false },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const warehouseIds = warehouses.map((warehouse) => warehouse.id);
  const reserved = await loadReserved(db, {
    warehouseId: input.warehouseId ?? undefined,
  });

  const found = await db.article.findMany({
    where: {
      AND: [
        searchWhere(input.search),
        input.categoryId ? { categoryId: input.categoryId } : {},
        await filterWhere(db, input.filter, warehouseIds, reserved),
        await articlesAfter(db, page?.cursor),
      ],
    },
    orderBy: BY_NAME,
    ...(page && { take: page.limit + 1 }),
    select: articleListSelect,
  });
  const articles = page ? found.slice(0, page.limit) : found;
  const nextCursor =
    articles.length < found.length ? (articles.at(-1)?.id ?? null) : null;

  const stocks = await db.stock.findMany({
    where: {
      warehouseId: { in: warehouseIds },
      // for the whole catalog, naming every article only slows it down
      ...((page ?? input.search ?? input.categoryId) && {
        articleId: { in: articles.map((article) => article.id) },
      }),
    },
    select: {
      articleId: true,
      warehouseId: true,
      quantity: true,
      minQuantity: true,
      targetQuantity: true,
      location: true,
      orderedAt: true,
    },
  });

  const cells = new Map<number, Record<number, StockCell>>();
  for (const stock of stocks) {
    const row = cells.get(stock.articleId) ?? {};
    row[stock.warehouseId] = {
      quantity: stock.quantity,
      reserved: reserved.of(stock.articleId, stock.warehouseId),
      minQuantity: stock.minQuantity,
      targetQuantity: stock.targetQuantity,
      location: stock.location,
      ordered: stock.orderedAt !== null,
    };
    cells.set(stock.articleId, row);
  }

  const rows = articles.map((article) => {
    const stock = cells.get(article.id) ?? {};
    const values = Object.values(stock);
    return {
      ...article,
      stock,
      total: values.reduce((sum, cell) => sum + cell.quantity, 0),
      belowMinimum: values.some(needsReorder),
      negative: values.some((cell) => cell.quantity < 0),
    };
  });

  return { warehouses, rows, nextCursor };
}

/**
 * The stock at the end of a local day, worked out from the bookings: all
 * articles that existed, with the warehouses in use plus those archived
 * since that had stock then. Minimums and locations have no history.
 */
export async function loadStockAt(
  db: Pick<typeof appDb, "article" | "booking" | "warehouse">,
  input: z.output<typeof stockAtInput>,
) {
  const end = localDay(input.date, 1);
  const articleWhere = {
    AND: [
      searchWhere(input.search),
      input.categoryId ? { categoryId: input.categoryId } : {},
      { createdAt: { lt: end } },
    ],
  };
  const [sums, candidates, articles] = await Promise.all([
    db.booking.groupBy({
      by: ["articleId", "warehouseId"],
      where: {
        createdAt: { lt: end },
        article: articleWhere,
        ...(input.warehouseId && { warehouseId: input.warehouseId }),
      },
      _sum: { quantity: true },
    }),
    db.warehouse.findMany({
      where: input.warehouseId
        ? { id: input.warehouseId }
        : { createdAt: { lt: end } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, archived: true },
    }),
    db.article.findMany({
      where: articleWhere,
      orderBy: BY_NAME,
      select: articleListSelect,
    }),
  ]);

  const cells = new Map<number, Record<number, { quantity: number }>>();
  const inUse = new Set<number>();
  for (const { articleId, warehouseId, _sum } of sums) {
    const quantity = _sum.quantity ?? 0;
    if (quantity === 0) continue;
    cells.set(articleId, {
      ...cells.get(articleId),
      [warehouseId]: { quantity },
    });
    inUse.add(warehouseId);
  }

  return {
    date: input.date,
    warehouses: candidates
      .filter(
        ({ id, archived }) =>
          !archived || inUse.has(id) || id === input.warehouseId,
      )
      .map(({ id, name }) => ({ id, name })),
    rows: articles
      .map((article) => {
        const stock = cells.get(article.id) ?? {};
        return {
          ...article,
          stock,
          total: Object.values(stock).reduce(
            (sum, cell) => sum + cell.quantity,
            0,
          ),
        };
      })
      // as in the stock list: deactivated articles only while they had stock
      .filter((row) => row.active || Object.keys(row.stock).length > 0),
  };
}

/**
 * Active articles whose available stock (stock minus open reservations) is
 * below their minimum in the warehouse (`needed`), plus those with an order
 * still under way. `onlyOpen` lists just what somebody has to order.
 */
export async function loadReorderList(
  db: Pick<typeof appDb, "stock" | "reservation">,
  warehouseId: number,
  { onlyOpen = false } = {},
) {
  const [stocks, reserved] = await Promise.all([
    db.stock.findMany({
      where: {
        warehouseId,
        article: { active: true },
        ...(onlyOpen
          ? { minQuantity: { gt: 0 }, orderedAt: null }
          : { OR: [{ minQuantity: { gt: 0 } }, { orderedAt: { not: null } }] }),
      },
      select: {
        quantity: true,
        minQuantity: true,
        targetQuantity: true,
        location: true,
        orderedQuantity: true,
        orderedAt: true,
        orderedBy: { select: publicUserSelect },
        article: {
          select: {
            id: true,
            code: true,
            name: true,
            unit: true,
            supplier: true,
            orderUrl: true,
            manufacturer: true,
            manufacturerNumber: true,
          },
        },
      },
      orderBy: { article: { name: "asc" } },
    }),
    loadReserved(db, { warehouseId }),
  ]);
  return stocks
    .map((stock) => {
      const state = {
        ...stock,
        reserved: reserved.of(stock.article.id, warehouseId),
      };
      const needed = needsReorder(state);
      return {
        ...state,
        needed,
        missing: needed ? state.minQuantity - availableOf(state) : 0,
        suggestion: needed ? reorderSuggestion(state) : 0,
      };
    })
    .filter((row) => row.needed || row.orderedAt !== null);
}

/** What the other warehouses can spare of each article, largest first. */
export async function loadSurplus(
  db: Pick<typeof appDb, "stock" | "reservation">,
  warehouseId: number,
  articleIds: number[],
) {
  type Surplus = {
    warehouse: { id: number; name: string };
    surplus: number;
  };
  const byArticle = new Map<number, Surplus[]>();
  if (articleIds.length === 0) return byArticle;
  const [stocks, reserved] = await Promise.all([
    db.stock.findMany({
      where: {
        articleId: { in: articleIds },
        warehouseId: { not: warehouseId },
        warehouse: { archived: false },
        quantity: { gt: 0 },
      },
      select: {
        articleId: true,
        quantity: true,
        minQuantity: true,
        targetQuantity: true,
        warehouse: { select: { id: true, name: true } },
      },
    }),
    loadReserved(db, { articleIds }),
  ]);
  for (const { articleId, warehouse, ...stock } of stocks) {
    const surplus = surplusOf({
      ...stock,
      reserved: reserved.of(articleId, warehouse.id),
    });
    if (surplus === 0) continue;
    byArticle.set(articleId, [
      ...(byArticle.get(articleId) ?? []),
      { warehouse, surplus },
    ]);
  }
  for (const entries of byArticle.values()) {
    entries.sort((a, b) => b.surplus - a.surplus);
  }
  return byArticle;
}
