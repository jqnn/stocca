import { getTranslations } from "next-intl/server";
import { db } from "~/server/db";
import { badRequest, getRouteUser, unauthorized } from "~/server/route-auth";
import {
  journalOrder,
  journalSelect,
  journalWhere,
} from "~/server/api/routers/booking";
import { journalInput } from "~/lib/validators";
import { csvResponse, toCsv, type CsvValue } from "~/lib/csv";

/** Upper bound of exported bookings, to keep the response reasonable. */
const EXPORT_MAX = 50_000;

const number = (value: string | null) => (value ? Number(value) : null);

/** Server-local "YYYY-MM-DD HH:MM:SS", which spreadsheets read as a date. */
function localDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** GET /api/export/bookings?warehouseId=&articleId=&userId=&type=&search=&from=&to= → CSV */
export async function GET(request: Request) {
  if (!(await getRouteUser())) return unauthorized();
  const params = new URL(request.url).searchParams;
  const parsed = journalInput.safeParse({
    warehouseId: number(params.get("warehouseId")),
    articleId: number(params.get("articleId")),
    userId: number(params.get("userId")),
    type: params.get("type"),
    search: params.get("search"),
    from: params.get("from"),
    to: params.get("to"),
  });
  if (!parsed.success) return badRequest();

  const t = await getTranslations();
  const bookings = await db.booking.findMany({
    where: await journalWhere(db, parsed.data),
    orderBy: journalOrder(parsed.data),
    take: EXPORT_MAX,
    select: journalSelect,
  });
  const header: CsvValue[] = [
    t("inventory.journal.when"),
    t("common.type"),
    t("inventory.articles.code"),
    t("inventory.journal.article"),
    t("inventory.warehouse"),
    t("inventory.journal.quantity"),
    t("inventory.articles.unit"),
    t("inventory.journal.stockAfter"),
    t("common.user"),
    t("inventory.journal.recipient"),
    t("inventory.journal.ticketColumn"),
    t("inventory.journal.comment"),
    t("inventory.journal.reversed"),
  ];
  const lines = bookings.map((booking): CsvValue[] => [
    localDateTime(booking.createdAt),
    t(`common.bookingTypes.${booking.type}`),
    booking.article.code,
    booking.article.name,
    booking.warehouse.name,
    booking.quantity,
    t(`common.unitNames.${booking.article.unit}`),
    booking.stockAfter,
    booking.user?.userName,
    booking.recipientUser
      ? (booking.recipientUser.displayName ?? booking.recipientUser.userName)
      : booking.recipientName,
    booking.ticket,
    booking.comment,
    booking.reversedBy ? "x" : "",
  ]);
  const date = new Date().toISOString().slice(0, 10);
  return csvResponse(toCsv([header, ...lines]), `stocca-bookings-${date}.csv`);
}
