import { getFormatter, getTranslations } from "next-intl/server";
import { db } from "~/server/db";
import { loadStockAt, loadStockList } from "~/server/stock-queries";
import { badRequest, getRouteUser, unauthorized } from "~/server/route-auth";
import { stockAtInput, stockListInput } from "~/lib/validators";
import { csvResponse, toCsv, type CsvValue } from "~/lib/csv";
import { localDate, localDay } from "~/lib/local-day";
import type { Translator } from "~/lib/i18n";

type Article = Awaited<ReturnType<typeof loadStockList>>["rows"][number];

const articleHeader = (t: Translator): CsvValue[] => [
  t("inventory.articles.code"),
  t("inventory.articles.name"),
  t("inventory.articles.category"),
  t("inventory.articles.unit"),
];

const articleCells = (
  t: Translator,
  row: Pick<Article, "code" | "name" | "category" | "unit">,
): CsvValue[] => [
  row.code,
  row.name,
  row.category.name,
  t(`common.unitNames.${row.unit}`),
];

/**
 * GET /api/export/stock?warehouseId=&categoryId=&search=&filter= → CSV
 * GET /api/export/stock?date=2026-12-31&warehouseId=&categoryId=&search= →
 * CSV of the quantities at the end of that day
 */
export async function GET(request: Request) {
  if (!(await getRouteUser())) return unauthorized();
  const params = new URL(request.url).searchParams;
  const number = (name: string) =>
    params.get(name) ? Number(params.get(name)) : null;
  const input = {
    warehouseId: number("warehouseId"),
    categoryId: number("categoryId"),
    search: params.get("search") ?? undefined,
  };
  const t = await getTranslations();

  const date = params.get("date");
  if (date !== null) {
    const parsed = stockAtInput.safeParse({ ...input, date });
    if (!parsed.success) return badRequest();
    const { warehouses, rows } = await loadStockAt(db, parsed.data);
    const format = await getFormatter();
    const day = format.dateTime(localDay(date), { dateStyle: "medium" });
    const header: CsvValue[] = [
      ...articleHeader(t),
      ...warehouses.map(
        ({ name }) =>
          `${name}: ${t("inventory.stock.quantityAt", { date: day })}`,
      ),
      t("inventory.stock.total"),
    ];
    const lines = rows.map((row): CsvValue[] => [
      ...articleCells(t, row),
      ...warehouses.map(({ id }) => row.stock[id]?.quantity ?? 0),
      row.total,
    ]);
    return csvResponse(toCsv([header, ...lines]), `stocca-stock-${date}.csv`);
  }

  const parsed = stockListInput.safeParse({
    ...input,
    filter: params.get("filter") ?? undefined,
  });
  if (!parsed.success) return badRequest();
  const { warehouses, rows } = await loadStockList(db, parsed.data);
  const header: CsvValue[] = [
    ...articleHeader(t),
    ...warehouses.flatMap((warehouse) => [
      `${warehouse.name}: ${t("inventory.stock.quantity")}`,
      `${warehouse.name}: ${t("inventory.reservations.reserved")}`,
      `${warehouse.name}: ${t("inventory.stock.minQuantity")}`,
      `${warehouse.name}: ${t("inventory.stock.targetQuantity")}`,
      `${warehouse.name}: ${t("inventory.stock.location")}`,
    ]),
    t("inventory.stock.total"),
  ];
  const lines = rows.map((row): CsvValue[] => [
    ...articleCells(t, row),
    ...warehouses.flatMap((warehouse) => {
      const cell = row.stock[warehouse.id];
      return [
        cell?.quantity ?? 0,
        cell?.reserved ?? 0,
        cell?.minQuantity ?? 0,
        cell?.targetQuantity ?? 0,
        cell?.location,
      ];
    }),
    row.total,
  ]);
  return csvResponse(
    toCsv([header, ...lines]),
    `stocca-stock-${localDate(new Date())}.csv`,
  );
}
