import { z } from "zod";
import { db } from "~/server/db";
import { getSettings } from "~/server/settings";
import { renderLabels, type LabelItem } from "~/server/labels";
import { badRequest, getRouteUser, unauthorized } from "~/server/route-auth";
import { isCode128Encodable } from "~/lib/code128";
import { id, labelFormat } from "~/lib/validators";

const query = z.union([
  z.object({
    ids: z
      .string()
      .transform((value) => value.split(",").map(Number))
      .pipe(z.array(id).min(1).max(500)),
    format: labelFormat.default("sheet"),
    start: z.coerce.number().int().min(1).default(1),
  }),
  // test print with frames, to adjust the layout in the settings
  z.object({ test: labelFormat }),
]);

/** GET /api/labels?ids=1,2&format=sheet|single&start=1 → PDF */
export async function GET(request: Request) {
  if (!(await getRouteUser())) return unauthorized();

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = query.safeParse(params);
  if (!parsed.success) return badRequest();

  const settings = await getSettings(db);
  const perSheet = settings.labelSheetColumns * settings.labelSheetRows;
  let items: LabelItem[];
  let format: "sheet" | "single";
  let start = 1;
  let border = false;

  if ("test" in parsed.data) {
    format = parsed.data.test;
    border = true;
    const sample = {
      code: `${settings.barcodePrefix}00042`,
      name: "Testetikett / test label – USB-C Kabel 2 m",
    };
    items = Array.from(
      { length: format === "sheet" ? perSheet : 1 },
      () => sample,
    );
  } else {
    format = parsed.data.format;
    start = Math.min(parsed.data.start, perSheet);
    const articles = await db.article.findMany({
      where: { id: { in: parsed.data.ids } },
      select: { id: true, code: true, name: true },
    });
    const byId = new Map(articles.map((article) => [article.id, article]));
    items = parsed.data.ids
      .map((articleId) => byId.get(articleId))
      .filter((article) => article !== undefined)
      // codes from other systems may contain characters Code 128 lacks
      .filter((article) => isCode128Encodable(article.code));
    if (items.length === 0) return badRequest("No printable articles");
  }

  const pdf = await renderLabels(items, settings, format, { start, border });
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="stocca-labels.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
