import { getTranslations } from "next-intl/server";
import { db } from "~/server/db";
import { loadStockList } from "~/server/stock-queries";
import { badRequest, getRouteUser, unauthorized } from "~/server/route-auth";
import { stockListInput } from "~/lib/validators";
import { csvResponse, toCsv, type CsvValue } from "~/lib/csv";

/** GET /api/export/stock?warehouseId=&categoryId=&search=&filter= → CSV */
export async function GET(request: Request) {
  if (!(await getRouteUser())) return unauthorized();
  const params = new URL(request.url).searchParams;
  const parsed = stockListInput.safeParse({
    warehouseId: params.get("warehouseId")
      ? Number(params.get("warehouseId"))
      : null,
    categoryId: params.get("categoryId")
      ? Number(params.get("categoryId"))
      : null,
    search: params.get("search") ?? undefined,
    filter: params.get("filter") ?? undefined,
  });
  if (!parsed.success) return badRequest();

  const t = await getTranslations();
  const { warehouses, rows } = await loadStockList(db, parsed.data);
  const header: CsvValue[] = [
    t("inventory.articles.code"),
    t("inventory.articles.name"),
    t("inventory.articles.category"),
    t("inventory.articles.unit"),
    ...warehouses.flatMap((warehouse) => [
      `${warehouse.name}: ${t("inventory.stock.quantity")}`,
      `${warehouse.name}: ${t("inventory.stock.minQuantity")}`,
      `${warehouse.name}: ${t("inventory.stock.targetQuantity")}`,
      `${warehouse.name}: ${t("inventory.stock.location")}`,
    ]),
    t("inventory.stock.total"),
  ];
  const lines = rows.map((row): CsvValue[] => [
    row.code,
    row.name,
    row.category.name,
    t(`common.unitNames.${row.unit}`),
    ...warehouses.flatMap((warehouse) => {
      const cell = row.stock[warehouse.id];
      return [
        cell?.quantity ?? 0,
        cell?.minQuantity ?? 0,
        cell?.targetQuantity ?? 0,
        cell?.location,
      ];
    }),
    row.total,
  ]);
  const date = new Date().toISOString().slice(0, 10);
  return csvResponse(toCsv([header, ...lines]), `stocca-stock-${date}.csv`);
}
