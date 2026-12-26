import { type Prisma, WarehouseRole } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  assertWarehouseRole,
  createTRPCRouter,
  getWarehouseRoles,
  operatorProcedure,
  protectedProcedure,
  publicUserSelect,
  roleIn,
  type TRPCContext,
} from "~/server/api/trpc";
import {
  articleByCodeInput,
  articleIdsInput,
  articleListInput,
  articlePageInput,
  createArticleInput,
  idInput,
  setArticleActiveInput,
  updateArticleInput,
} from "~/lib/validators";
import { getSettings } from "~/server/settings";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { articleCode } from "~/lib/article-code";
import { searchWords } from "~/lib/article-search";
import { actorOf, audit } from "~/server/audit";
import { withConflict } from "~/server/api/prisma-errors";
import { assertArticleMediaAllowedInDemo } from "~/server/demo/guard";
import { loadReserved } from "~/server/reservations";

/** Article columns of lists (no photo: it is large). */
const articleListSelect = {
  id: true,
  code: true,
  name: true,
  unit: true,
  active: true,
  labelPrinted: true,
  manufacturer: true,
  manufacturerNumber: true,
  compatibleWith: true,
  category: { select: { id: true, name: true } },
} satisfies Prisma.ArticleSelect;

/**
 * Every word has to occur, but each may be in another field: "HP M404" finds
 * the toner by HP that fits a "LaserJet Pro M404dn".
 */
function searchWhere(search: string | undefined): Prisma.ArticleWhereInput {
  return {
    AND: searchWords(search).map((word) => ({
      OR: [
        { name: { contains: word } },
        { code: { contains: word } },
        { manufacturer: { contains: word } },
        { manufacturerNumber: { contains: word } },
        { supplier: { contains: word } },
        { compatibleWith: { contains: word } },
      ],
    })),
  };
}

/** Order of article lists; `articlesAfter` continues in it. */
const BY_NAME = [
  { name: "asc" },
  { id: "asc" },
] satisfies Prisma.ArticleOrderByWithRelationInput[];

/** Articles after the one with the id `cursor`, in the order `BY_NAME`. */
async function articlesAfter(
  db: Pick<TRPCContext["db"], "article">,
  cursor: number | null | undefined,
): Promise<Prisma.ArticleWhereInput> {
  if (!cursor) return {};
  const last = await db.article.findUnique({
    where: { id: cursor },
    select: { name: true },
  });
  if (!last) return { id: { gt: cursor } };
  return {
    // the first condition is redundant, but lets the index find the start
    name: { gte: last.name },
    OR: [{ name: { gt: last.name } }, { id: { gt: cursor } }],
  };
}

function listWhere(
  input: z.output<typeof articleListInput>,
): Prisma.ArticleWhereInput {
  return {
    ...searchWhere(input.search),
    ...(input.categoryId && { categoryId: input.categoryId }),
    ...(!input.includeInactive && { active: true }),
    ...(input.unprintedOnly && { labelPrinted: false }),
  };
}

/** Adds each article's stock over all (not archived) warehouses. */
async function withTotals<T extends { id: number }>(
  db: Pick<TRPCContext["db"], "stock">,
  articles: T[],
) {
  const totals = await db.stock.groupBy({
    by: ["articleId"],
    where: {
      articleId: { in: articles.map((article) => article.id) },
      warehouse: { archived: false },
    },
    _sum: { quantity: true },
  });
  const totalByArticle = new Map(
    totals.map((row) => [row.articleId, row._sum.quantity ?? 0]),
  );
  return articles.map((article) => ({
    ...article,
    total: totalByArticle.get(article.id) ?? 0,
  }));
}

export { articleListSelect, articlesAfter, BY_NAME, searchWhere };

const EDITABLE_FIELDS = [
  "name",
  "categoryId",
  "unit",
  "description",
  "manufacturer",
  "manufacturerNumber",
  "supplier",
  "compatibleWith",
  "orderUrl",
  "image",
] as const;

export const articleRouter = createTRPCRouter({
  /** The whole catalog at once, for the REST API. */
  list: protectedProcedure
    .input(articleListInput)
    .query(async ({ ctx, input }) => {
      const articles = await ctx.db.article.findMany({
        where: listWhere(input),
        orderBy: BY_NAME,
        select: articleListSelect,
      });
      return withTotals(ctx.db, articles);
    }),

  /** The catalog page by page, for the website. */
  page: protectedProcedure
    .input(articlePageInput)
    .query(async ({ ctx, input }) => {
      const articles = await ctx.db.article.findMany({
        where: {
          AND: [listWhere(input), await articlesAfter(ctx.db, input.cursor)],
        },
        orderBy: BY_NAME,
        take: input.limit + 1,
        select: articleListSelect,
      });
      const rows = articles.slice(0, input.limit);
      return {
        rows: await withTotals(ctx.db, rows),
        nextCursor:
          articles.length > input.limit ? (rows.at(-1)?.id ?? null) : null,
      };
    }),

  /** Ids of every article the filter matches, to select them all. */
  ids: protectedProcedure
    .input(articleListInput)
    .query(async ({ ctx, input }) => {
      const articles = await ctx.db.article.findMany({
        where: listWhere(input),
        orderBy: BY_NAME,
        select: { id: true },
      });
      return articles.map((article) => article.id);
    }),

  /** The article with its stock in every (not archived) warehouse. */
  get: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const [article, warehouses, roles, reserved] = await Promise.all([
      ctx.db.article.findUnique({
        where: { id: input.id },
        include: {
          category: { select: { id: true, name: true } },
          createdBy: { select: publicUserSelect },
          stocks: {
            include: { orderedBy: { select: publicUserSelect } },
          },
        },
      }),
      ctx.db.warehouse.findMany({
        where: { archived: false },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      getWarehouseRoles(ctx),
      loadReserved(ctx.db, { articleIds: [input.id] }),
    ]);
    if (!article) throw new TRPCError({ code: "NOT_FOUND" });
    const { stocks, ...rest } = article;
    const byWarehouse = new Map(
      stocks.map((stock) => [stock.warehouseId, stock]),
    );
    return {
      ...rest,
      canEdit: ctx.user.role !== "USER",
      stocks: warehouses.map((warehouse) => {
        const stock = byWarehouse.get(warehouse.id);
        return {
          warehouseId: warehouse.id,
          warehouseName: warehouse.name,
          role: roleIn(roles, warehouse.id),
          quantity: stock?.quantity ?? 0,
          minQuantity: stock?.minQuantity ?? 0,
          targetQuantity: stock?.targetQuantity ?? 0,
          reserved: reserved.of(input.id, warehouse.id),
          location: stock?.location ?? null,
          orderedQuantity: stock?.orderedQuantity ?? null,
          orderedAt: stock?.orderedAt ?? null,
          orderedBy: stock?.orderedBy ?? null,
        };
      }),
    };
  }),

  /** Scan lookup by barcode; null if no article has the code. */
  byCode: protectedProcedure
    .input(articleByCodeInput)
    .query(async ({ ctx, input }) => {
      const article = await ctx.db.article.findUnique({
        where: { code: input.code },
        select: {
          ...articleListSelect,
          image: true,
          ...(input.warehouseId && {
            stocks: {
              where: { warehouseId: input.warehouseId },
              select: { quantity: true, minQuantity: true, location: true },
            },
          }),
        },
      });
      if (!article) return null;
      const { stocks, ...rest } = article as typeof article & {
        stocks?: {
          quantity: number;
          minQuantity: number;
          location: string | null;
        }[];
      };
      const stock = stocks?.[0] ?? null;
      const reserved =
        stock && input.warehouseId
          ? (
              await loadReserved(ctx.db, {
                warehouseId: input.warehouseId,
                articleIds: [article.id],
              })
            ).of(article.id, input.warehouseId)
          : 0;
      return { ...rest, stock: stock && { ...stock, reserved } };
    }),

  /**
   * Creates an article. Its barcode is the current prefix plus the id, set
   * in the same transaction. An optional first stock entry needs STAFF in
   * that warehouse and is booked as initial stock.
   */
  create: operatorProcedure
    .input(createArticleInput)
    .mutation(async ({ ctx, input }) => {
      const { initialStock, code, ...data } = input;
      assertArticleMediaAllowedInDemo(null, data);
      if (initialStock) {
        await assertWarehouseRole(
          ctx,
          initialStock.warehouseId,
          WarehouseRole.STAFF,
        );
        const warehouse = await ctx.db.warehouse.findUnique({
          where: { id: initialStock.warehouseId },
          select: { archived: true },
        });
        if (warehouse?.archived) {
          throw new TRPCError({
            code: "CONFLICT",
            message: INVENTORY_ERRORS.WAREHOUSE_ARCHIVED,
          });
        }
      }
      const category = await ctx.db.category.findUnique({
        where: { id: data.categoryId },
        select: { id: true },
      });
      if (!category) throw new TRPCError({ code: "BAD_REQUEST" });
      // a scanned code must not belong to a kit either
      if (
        code &&
        (await ctx.db.kit.findUnique({ where: { code }, select: { id: true } }))
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: INVENTORY_ERRORS.CODE_TAKEN,
        });
      }

      const { barcodePrefix } = await getSettings(ctx.db);
      const article = await withConflict(
        () =>
          ctx.db.$transaction(async (tx) => {
            const created = await tx.article.create({
              // placeholder until the id is known
              data: {
                ...data,
                code: code ?? randomUUID(),
                createdById: ctx.user.id,
              },
              select: { id: true, code: true, name: true },
            });
            const article = code
              ? created
              : await tx.article.update({
                  where: { id: created.id },
                  data: { code: articleCode(barcodePrefix, created.id) },
                  select: { id: true, code: true, name: true },
                });
            if (initialStock) {
              await tx.stock.create({
                data: {
                  articleId: article.id,
                  warehouseId: initialStock.warehouseId,
                  quantity: initialStock.quantity,
                  minQuantity: initialStock.minQuantity,
                  location: initialStock.location,
                },
              });
              if (initialStock.quantity > 0) {
                await tx.booking.create({
                  data: {
                    type: "INITIAL",
                    articleId: article.id,
                    warehouseId: initialStock.warehouseId,
                    quantity: initialStock.quantity,
                    stockAfter: initialStock.quantity,
                    userId: ctx.user.id,
                  },
                });
              }
            }
            return article;
          }),
        INVENTORY_ERRORS.CODE_TAKEN,
      );
      await audit(ctx.db, {
        action: "ARTICLE_CREATED",
        actor: actorOf(ctx),
        target: { id: article.id, name: `${article.code} ${article.name}` },
      });
      return article;
    }),

  update: operatorProcedure
    .input(updateArticleInput)
    .mutation(async ({ ctx, input }) => {
      const { id, ...data } = input;
      const before = await ctx.db.article.findUnique({ where: { id } });
      if (!before) throw new TRPCError({ code: "NOT_FOUND" });
      assertArticleMediaAllowedInDemo(before, data);
      const article = await ctx.db.article.update({
        where: { id },
        data,
        select: { id: true, code: true, name: true },
      });
      const changed = EDITABLE_FIELDS.filter(
        (field) => before[field] !== data[field],
      );
      if (changed.length > 0) {
        await audit(ctx.db, {
          action: "ARTICLE_UPDATED",
          actor: actorOf(ctx),
          target: { id: article.id, name: `${article.code} ${article.name}` },
          details: { fields: changed },
        });
      }
      return article;
    }),

  /** Deactivates or reactivates an article; it keeps its stock and history. */
  setActive: operatorProcedure
    .input(setArticleActiveInput)
    .mutation(async ({ ctx, input }) => {
      const article = await ctx.db.article.update({
        where: { id: input.id },
        data: { active: input.active },
        select: { id: true, code: true, name: true, active: true },
      });
      await audit(ctx.db, {
        action: input.active ? "ARTICLE_ACTIVATED" : "ARTICLE_DEACTIVATED",
        actor: actorOf(ctx),
        target: { id: article.id, name: `${article.code} ${article.name}` },
      });
      return article;
    }),

  /** Grid of the label sheet, for choosing the first free position. */
  labelLayout: protectedProcedure.query(async ({ ctx }) => {
    const settings = await getSettings(ctx.db);
    return {
      columns: settings.labelSheetColumns,
      rows: settings.labelSheetRows,
    };
  }),

  /** Called after a label PDF was opened. */
  markLabelsPrinted: protectedProcedure
    .input(articleIdsInput)
    .mutation(async ({ ctx, input }) => {
      const { count } = await ctx.db.article.updateMany({
        where: { id: { in: input.ids } },
        data: { labelPrinted: true },
      });
      return { count };
    }),
});
