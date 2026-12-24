/**
 * Read models of the stock list and the reorder list, shared by the tRPC
 * routers, the CSV export and the low-stock email.
 */
import type { db as appDb } from "~/server/db";
import type { z } from "zod";
import type { Prisma } from "@prisma/client";
import type { stockListInput, stockPageInput } from "~/lib/validators";
import {
  articleListSelect,
  articlesAfter,
  BY_NAME,
  searchWhere,
} from "~/server/api/routers/article";
import { publicUserSelect } from "~/server/api/trpc";
import { availableOf, needsReorder, reorderSuggestion } from "~/lib/reorder";
import { loadReserved } from "~/server/reservations";

type Db = Pick<typeof appDb, "article" | "stock" | "warehouse">;

export type StockCell = {
  quantity: number;
  minQuantity: number;
  targetQuantity: number;
  location: string | null;
  ordered: boolean;
};

type StockFilter = z.output<typeof stockListInput>;

function filterWhere(
  db: Db,
  filter: StockFilter["filter"],
  warehouseIds: number[],
): Prisma.ArticleWhereInput {
  const some = (where: Prisma.StockWhereInput) => ({
    stocks: { some: { warehouseId: { in: warehouseIds }, ...where } },
  });
  switch (filter) {
    case "belowMinimum":
      return {
        active: true,
        ...some({
          minQuantity: { gt: 0 },
          quantity: { lt: db.stock.fields.minQuantity },
        }),
      };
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

  const found = await db.article.findMany({
    where: {
      AND: [
        searchWhere(input.search),
        input.categoryId ? { categoryId: input.categoryId } : {},
        filterWhere(db, input.filter, warehouseIds),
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
      belowMinimum: values.some(
        (cell) => cell.minQuantity > 0 && cell.quantity < cell.minQuantity,
      ),
      negative: values.some((cell) => cell.quantity < 0),
    };
  });

  return { warehouses, rows, nextCursor };
}

/**
 * Active articles whose available stock (stock minus open reservations) is
 * below their minimum in the warehouse.
 */
export async function loadReorderList(
  db: Pick<typeof appDb, "stock" | "reservationItem">,
  warehouseId: number,
  { onlyOpen = false } = {},
) {
  const [stocks, reserved] = await Promise.all([
    db.stock.findMany({
      where: {
        warehouseId,
        minQuantity: { gt: 0 },
        article: { active: true },
        ...(onlyOpen && { orderedAt: null }),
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
      return {
        ...state,
        missing: state.minQuantity - availableOf(state),
        suggestion: reorderSuggestion(state),
        needed: needsReorder(state),
      };
    })
    .filter((row) => row.needed)
    .map(({ needed: _needed, ...row }) => row);
}
