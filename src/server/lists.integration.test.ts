/**
 * Paging of the long lists against a real MySQL/MariaDB: the pages together
 * must be exactly the whole list. Runs only with TEST_DATABASE_URL (see
 * bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCaller } from "~/server/api/root";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("paged lists (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const suffix = `pg${Date.now().toString(36)}`;
  let api: ReturnType<typeof createCaller>;
  let userId: number;
  let warehouseId: number;
  let categoryId: number;
  let articleIds: number[];

  /** Follows `nextCursor` until the end. */
  async function allPages<T>(
    load: (
      cursor: number | null,
    ) => Promise<{ rows: T[]; nextCursor: number | null }>,
  ) {
    const rows: T[] = [];
    let cursor: number | null = null;
    for (let page = 0; page < 50; page++) {
      const result = await load(cursor);
      rows.push(...result.rows);
      cursor = result.nextCursor;
      if (cursor === null) return rows;
    }
    throw new Error("Paging does not end");
  }

  beforeAll(async () => {
    const method =
      (await db.authMethod.findFirst({ where: { type: "LOCAL" } })) ??
      (await db.authMethod.create({
        data: { description: `local-${suffix}` },
      }));
    userId = (
      await db.user.create({
        data: {
          userName: `user-${suffix}`,
          displayName: `Recipient ${suffix}`,
          authMethodId: method.id,
        },
      })
    ).id;
    warehouseId = (await db.warehouse.create({ data: { name: suffix } })).id;
    categoryId = (await db.category.create({ data: { name: suffix } })).id;

    // names repeat and do not follow the ids; the last two are inactive
    const names = ["Mouse", "Cable", "cable", "Toner", "Cable", "Adapter"];
    articleIds = [];
    for (const [index, name] of [...names, "Old", "Older"].entries()) {
      const article = await db.article.create({
        data: {
          code: `${suffix}-${index}`,
          name,
          categoryId,
          active: index < names.length,
        },
      });
      articleIds.push(article.id);
    }
    const stock = [
      { quantity: 5, minQuantity: 10 },
      { quantity: 10, minQuantity: 10 },
      { quantity: -1, minQuantity: 0 },
      { quantity: 0, minQuantity: 1 },
      { quantity: 3, minQuantity: 0 },
      null, // never booked
      { quantity: 2, minQuantity: 5 }, // inactive with stock
      { quantity: 0, minQuantity: 5 }, // inactive without stock
    ];
    await db.stock.createMany({
      data: stock.flatMap((row, index) =>
        row ? [{ ...row, articleId: articleIds[index]!, warehouseId }] : [],
      ),
    });

    // ids do not follow the time, and some bookings share a timestamp
    const minutes = [5, 1, 3, 3, 3, 2, 9, 9, 0];
    for (const [index, minute] of minutes.entries()) {
      await db.booking.create({
        data: {
          type: index % 2 ? "RECEIPT" : "WITHDRAWAL",
          articleId: articleIds[0]!,
          warehouseId,
          quantity: 1,
          stockAfter: 1,
          userId,
          createdAt: new Date(Date.UTC(2026, 0, 15, 12, minute)),
          ...(index === 1 && { recipientUserId: userId }),
          ...(index === 2 && { recipientName: `Guest ${suffix}` }),
          ...(index === 3 && { ticket: `T-${suffix}` }),
          ...(index === 4 && { comment: `about ${suffix}` }),
        },
      });
    }

    api = createCaller({
      db: db as never,
      headers: new Headers(),
      session: {
        user: {
          id: String(userId),
          userName: suffix,
          displayName: null,
          email: null,
          image: null,
        },
        expires: new Date(Date.now() + 60_000).toISOString(),
      },
    });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("pages the journal by time without gaps or repeats", async () => {
    const expected = await db.booking.findMany({
      where: { warehouseId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true },
    });
    for (const limit of [1, 2, 4, 9]) {
      const rows = await allPages(async (cursor) => {
        const page = await api.booking.journal({ warehouseId, limit, cursor });
        return { rows: page.entries, nextCursor: page.nextCursor };
      });
      expect(rows.map((row) => row.id)).toEqual(expected.map((row) => row.id));
    }
  });

  it("keeps the other filters on later pages", async () => {
    const rows = await allPages(async (cursor) => {
      const page = await api.booking.journal({
        warehouseId,
        type: "RECEIPT",
        from: "2026-01-01",
        to: "2026-01-31",
        limit: 1,
        cursor,
      });
      return { rows: page.entries, nextCursor: page.nextCursor };
    });
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.type === "RECEIPT")).toBe(true);
  });

  it("searches recipient, ticket and comment, with and without filters", async () => {
    for (const filter of [{}, { warehouseId }]) {
      const rows = await allPages(async (cursor) => {
        const page = await api.booking.journal({
          ...filter,
          search: suffix,
          limit: 3,
          cursor,
        });
        return { rows: page.entries, nextCursor: page.nextCursor };
      });
      expect(rows).toHaveLength(4);
      expect(new Set(rows.map((row) => row.id)).size).toBe(4);
    }
  });

  it("pages the catalog like the whole list", async () => {
    for (const includeInactive of [false, true]) {
      const filter = { categoryId, includeInactive };
      const list = await api.article.list(filter);
      expect(list).toHaveLength(includeInactive ? 8 : 6);
      for (const limit of [1, 3, 8]) {
        expect(
          await allPages((cursor) =>
            api.article.page({ ...filter, limit, cursor }),
          ),
        ).toEqual(list);
      }
      expect(await api.article.ids(filter)).toEqual(list.map((row) => row.id));
    }
  });

  it("filters and pages the stock list", async () => {
    // positions in `articleIds`
    const expected = {
      all: [0, 1, 2, 3, 4, 5, 6],
      belowMinimum: [0, 3],
      negative: [2],
    } as const;
    for (const filter of ["all", "belowMinimum", "negative"] as const) {
      const input = { warehouseId, categoryId, filter };
      const { rows } = await api.stock.list(input);
      expect(rows.map((row) => row.id).sort((a, b) => a - b)).toEqual(
        expected[filter].map((index) => articleIds[index]),
      );
      expect(
        await allPages((cursor) =>
          api.stock.page({ ...input, limit: 2, cursor }),
        ),
      ).toEqual(rows);
    }
  });

  it("counts the bookings of each stocktake", async () => {
    const stocktake = await db.stocktake.create({
      data: { warehouseId, status: "COMPLETED" },
    });
    const empty = await db.stocktake.create({
      data: { warehouseId, status: "CANCELLED" },
    });
    await db.booking.updateMany({
      where: { warehouseId, type: "RECEIPT" },
      data: { stocktakeId: stocktake.id },
    });
    const { rows } = await api.stocktake.list({ warehouseId });
    expect(
      rows.map((row) => [row.id, row._count.bookings, row._count.items]),
    ).toEqual([
      [empty.id, 0, 0],
      [stocktake.id, 4, 0],
    ]);
  });
});
