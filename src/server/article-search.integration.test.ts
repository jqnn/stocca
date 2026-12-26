/**
 * Finding articles by the devices they fit, against a real MySQL/MariaDB.
 * Runs only with TEST_DATABASE_URL (see bookings.integration.test.ts).
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ApiCaller, createFixtures } from "~/test/database";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("article search (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const fixtures = createFixtures(db, "asearch");
  // keeps the hits apart from what other test files create
  const model = `M${Date.now().toString(36)}`;
  let api: ApiCaller;
  let operatorId: number;
  let warehouseId: number;
  let toner: number;
  let drum: number;

  const ids = (rows: { id: number }[]) => rows.map((row) => row.id);

  beforeAll(async () => {
    const operator = await fixtures.user("OPERATOR");
    operatorId = operator.id;
    api = fixtures.as(operator);
    warehouseId = await fixtures.warehouse();
    toner = await fixtures.article({
      name: "Toner schwarz 59A",
      manufacturer: "HP",
      compatibleWith: `HP LaserJet Pro ${model}dn\nHP LaserJet Pro M304a`,
    });
    drum = await fixtures.article({
      name: `Trommel ${model}`,
      manufacturer: "Brother",
    });
  });

  afterAll(() => db.$disconnect());

  it("finds an article by the device it fits", async () => {
    const { rows } = await api.article.page({ search: `hp ${model}` });
    expect(ids(rows)).toEqual([toner]);
    expect(rows[0]?.compatibleWith).toContain(`${model}dn`);
  });

  it("finds the words of a search in any order and field", async () => {
    // manufacturer, name and device
    expect(
      ids(await api.article.list({ search: `${model} toner laserjet hp` })),
    ).toEqual([toner]);
    expect(ids(await api.article.list({ search: model }))).toEqual([
      toner,
      drum,
    ]);
  });

  it("needs every word", async () => {
    expect(await api.article.list({ search: `${model} Kyocera` })).toEqual([]);
  });

  it("finds it in the stock list too", async () => {
    const { rows } = await api.stock.page({
      warehouseId,
      search: `hp ${model}`,
    });
    expect(ids(rows)).toEqual([toner]);
  });

  it("saves the devices and records the change", async () => {
    const article = await db.article.findUniqueOrThrow({
      where: { id: drum },
      select: { name: true, categoryId: true, unit: true },
    });
    await api.article.update({
      ...article,
      id: drum,
      manufacturer: "Brother",
      compatibleWith: `  Brother HL-${model}  `,
    });
    expect(await api.article.get({ id: drum })).toMatchObject({
      compatibleWith: `Brother HL-${model}`,
    });
    const entry = await db.auditLog.findFirst({
      where: { actorId: operatorId, action: "ARTICLE_UPDATED" },
      orderBy: { id: "desc" },
    });
    expect(entry?.details).toEqual({ fields: ["compatibleWith"] });

    await api.article.update({ ...article, id: drum, compatibleWith: "" });
    expect(await api.article.get({ id: drum })).toMatchObject({
      compatibleWith: null,
    });
  });
});
