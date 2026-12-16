/**
 * Read models of the stock list and the reorder list, shared by the tRPC
 * routers, the CSV export and the low-stock email.
 */
import type { db as appDb } from "~/server/db";
import type { z } from "zod";
import type { stockListInput } from "~/lib/validators";
import { articleListSelect, searchWhere } from "~/server/api/routers/article";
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

export async function loadStockList(
  db: Db,
  input: z.output<typeof stockListInput>,
) {
  const warehouses = await db.warehouse.findMany({
    where: input.warehouseId ? { id: input.warehouseId } : { archived: false },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const warehouseIds = warehouses.map((warehouse) => warehouse.id);

  const [articles, stocks] = await Promise.all([
    db.article.findMany({
      where: {
        ...searchWhere(input.search),
        ...(input.categoryId && { categoryId: input.categoryId }),
      },
      orderBy: { name: "asc" },
      select: articleListSelect,
    }),
    db.stock.findMany({
      where: { warehouseId: { in: warehouseIds } },
      select: {
        articleId: true,
        warehouseId: true,
        quantity: true,
        minQuantity: true,
        targetQuantity: true,
        location: true,
        orderedAt: true,
      },
    }),
  ]);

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

  const rows = articles
    .map((article) => {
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
    })
    // deactivated articles only while they still have stock
    .filter(
      (row) =>
        row.active || Object.values(row.stock).some((cell) => cell.quantity),
    )
    .filter((row) =>
      input.filter === "belowMinimum"
        ? row.belowMinimum && row.active
        : input.filter === "negative"
          ? row.negative
          : true,
    );

  return { warehouses, rows };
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
