import { createFormatter, createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "~/messages/de-DE";
import type { Translator } from "~/lib/i18n";
import {
  countListPdf,
  protocolCsv,
  protocolPdf,
  type StocktakeReport,
} from "~/server/stocktake-report";
import { pdfTexts } from "~/test/pdf";

const i18n = {
  t: createTranslator({ locale: "de-DE", messages }) as unknown as Translator,
  // like `getFormatter()` on the server
  format: createFormatter({
    locale: "de-DE",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }),
};

/** Reports show the local time of the server, whatever zone it is in. */
const at = (hours: number, minutes: number) =>
  new Date(2026, 11, 12, hours, minutes);

const line = (name: string, data: object = {}) => ({
  location: "Regal 1",
  code: `IT-${name}`,
  name,
  unit: "PIECE" as const,
  expected: 5,
  counted: 5,
  countedBy: "Lena Berger",
  countedAt: at(9, 30),
  ...data,
});

const report: StocktakeReport = {
  id: 7,
  warehouse: "Zentrale",
  blind: false,
  comment: "Jahresinventur 2026",
  createdAt: at(8, 15),
  createdBy: "Max Vogt",
  closedAt: at(16, 40),
  closedBy: "Max Vogt",
  items: [
    line("Kabel", { expected: 10, counted: 7 }),
    line("Maus"),
    line("Toner", { expected: 0, counted: 2, location: null }),
  ],
  uncounted: [
    {
      location: "Regal 2",
      code: "IT-9",
      name: "Adapter",
      unit: "PIECE",
      expected: 37,
    },
  ],
};

describe("stocktake protocol", () => {
  it("shows who counted what, with the differences", async () => {
    const [page, ...others] = await pdfTexts(await protocolPdf(report, i18n));
    expect(others).toHaveLength(0);
    expect(page![0]).toBe("Inventurprotokoll");
    const text = page!.join("|");
    expect(text).toContain("Zentrale");
    expect(text).toContain("Jahresinventur 2026");
    expect(text).toContain("12.12.2026, 08:15, Max Vogt");
    expect(text).toContain("12.12.2026, 16:40, Max Vogt");
    expect(text).toContain("3 Artikel gezählt, 2 mit Differenz");
    // location, code, article, unit, expected, counted, difference, by, when
    expect(text).toContain(
      "Regal 1|IT-Kabel|Kabel|Stück|10|7|-3|Lena Berger|12.12.26, 09:30",
    );
    expect(text).toContain("IT-Maus|Maus|Stück|5|5|0|Lena Berger");
    expect(text).toContain("IT-Toner|Toner|Stück|0|2|+2|Lena Berger");
    expect(text).toContain("Seite 1 von 1");
    expect(text).toContain("Unterschrift");
  });

  it("continues on further pages with the table header", async () => {
    const items = Array.from({ length: 90 }, (_, index) =>
      line(`Artikel ${index}`),
    );
    const pages = await pdfTexts(await protocolPdf({ ...report, items }, i18n));
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((page, index) => {
      expect(page).toContain("Differenz");
      expect(page).toContain(`Seite ${index + 1} von ${pages.length}`);
    });
    const shown = pages.flat().filter((text) => /^Artikel \d+$/.test(text));
    expect(shown).toEqual(items.map((item) => item.name));
  });

  it("prints names with characters the PDF font lacks", async () => {
    const items = [line("Kabel → 中文 „lang“")];
    const [page] = await pdfTexts(
      await protocolPdf({ ...report, items }, i18n),
    );
    expect(page).toContain("Kabel ? ?? „lang“");
  });

  it("exports the same lines as CSV", () => {
    const rows = protocolCsv(report, i18n).trim().split("\r\n");
    expect(rows).toHaveLength(4);
    expect(rows[1]).toBe(
      "Zentrale;Regal 1;IT-Kabel;Kabel;Stück;10;7;-3;Lena Berger;2026-12-12 09:30:00",
    );
    expect(rows[3]).toContain("Zentrale;;IT-Toner;Toner;Stück;0;2;2;");
  });
});

describe("count list", () => {
  it("lists what is still to be counted", async () => {
    const [page] = await pdfTexts(await countListPdf(report, i18n));
    expect(page![0]).toBe("Zählliste");
    expect(page!.join("|")).toContain("Regal 2|IT-9|Adapter|Stück|37");
    expect(page).not.toContain("Kabel");
  });

  it("does not give the stock away in a blind stocktake", async () => {
    const [page] = await pdfTexts(
      await countListPdf({ ...report, blind: true }, i18n),
    );
    expect(page!.join("|")).toContain("Regal 2|IT-9|Adapter|Stück");
    expect(page).not.toContain("37");
    expect(page).not.toContain("Soll");
  });
});
