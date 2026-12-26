import { StocktakeStatus } from "@prisma/client";
import { getFormatter, getTranslations } from "next-intl/server";
import { z } from "zod";
import { db } from "~/server/db";
import { pdfResponse } from "~/server/pdf";
import { badRequest, getRouteUser, unauthorized } from "~/server/route-auth";
import {
  countListPdf,
  loadStocktakeReport,
  protocolCsv,
  protocolPdf,
} from "~/server/stocktake-report";
import { csvResponse } from "~/lib/csv";

const query = z.object({
  id: z.coerce.number().int().positive(),
  /** `list`: what an open stocktake still has to count, as PDF. */
  format: z.enum(["pdf", "csv", "list"]).default("pdf"),
});

/** GET /api/export/stocktakes/1?format=pdf|csv|list → PDF or CSV */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await getRouteUser())) return unauthorized();
  const parsed = query.safeParse({
    ...(await params),
    format: new URL(request.url).searchParams.get("format") ?? undefined,
  });
  if (!parsed.success) return badRequest();

  const { id, format } = parsed.data;
  const found = await loadStocktakeReport(db, id);
  // a list to count from, or the protocol of what was booked in the end
  const status =
    format === "list" ? StocktakeStatus.OPEN : StocktakeStatus.COMPLETED;
  if (found?.status !== status) {
    return new Response("Not found", { status: 404 });
  }

  const i18n = { t: await getTranslations(), format: await getFormatter() };
  const { report } = found;
  switch (format) {
    case "list":
      return pdfResponse(
        await countListPdf(report, i18n),
        `stocca-count-sheet-${id}.pdf`,
      );
    case "csv":
      return csvResponse(
        protocolCsv(report, i18n),
        `stocca-stocktake-${id}.csv`,
      );
    case "pdf":
      return pdfResponse(
        await protocolPdf(report, i18n),
        `stocca-stocktake-${id}.pdf`,
      );
  }
}
