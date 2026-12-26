/**
 * Documents of a stocktake: the printable list of what is still to be
 * counted, and the protocol of a completed one as PDF or CSV.
 */
import type { Unit } from "@prisma/client";
import type { useFormatter } from "next-intl";
import type { db as appDb } from "~/server/db";
import { localDateTime, toCsv, type CsvValue } from "~/lib/csv";
import type { Translator } from "~/lib/i18n";
import { renderTableDocument, type TableColumn } from "~/server/pdf";
import { byLocation, loadCounts } from "~/server/stocktake";

type I18n = { t: Translator; format: ReturnType<typeof useFormatter> };

type Line = {
  location: string | null;
  code: string;
  name: string;
  unit: Unit;
  /** Stock according to the system (when it was counted). */
  expected: number;
};

export type StocktakeReport = {
  id: number;
  warehouse: string;
  blind: boolean;
  comment: string | null;
  createdAt: Date;
  createdBy: string | null;
  closedAt: Date | null;
  closedBy: string | null;
  /** Counts along the shelves. */
  items: (Line & {
    counted: number;
    countedBy: string | null;
    countedAt: Date;
  })[];
  /** Articles with stock nobody counted yet, along the shelves. */
  uncounted: Line[];
};

const nameOf = (
  user: { userName: string; displayName: string | null } | null,
) => (user ? (user.displayName ?? user.userName) : null);

const userSelect = { select: { userName: true, displayName: true } } as const;

/** Everything the documents show of a stocktake; null if there is none. */
export async function loadStocktakeReport(db: typeof appDb, id: number) {
  const stocktake = await db.stocktake.findUnique({
    where: { id },
    include: {
      warehouse: { select: { name: true } },
      createdBy: userSelect,
      closedBy: userSelect,
    },
  });
  if (!stocktake) return null;
  const { items, uncounted } = await loadCounts(db, stocktake);
  const report: StocktakeReport = {
    id: stocktake.id,
    warehouse: stocktake.warehouse.name,
    blind: stocktake.blind,
    comment: stocktake.comment,
    createdAt: stocktake.createdAt,
    createdBy: nameOf(stocktake.createdBy),
    closedAt: stocktake.closedAt,
    closedBy: nameOf(stocktake.closedBy),
    items: items.sort(byLocation).map((item) => ({
      location: item.location,
      code: item.article.code,
      name: item.article.name,
      unit: item.article.unit,
      expected: item.stockAtCount,
      counted: item.counted,
      countedBy: nameOf(item.countedBy),
      countedAt: item.updatedAt,
    })),
    uncounted: uncounted.map((row) => ({
      location: row.location,
      code: row.article.code,
      name: row.article.name,
      unit: row.article.unit,
      expected: row.quantity,
    })),
  };
  return { status: stocktake.status, report };
}

/** When something happened and who did it. */
function event({ t, format }: I18n, date: Date | null, name: string | null) {
  if (!date) return "–";
  return t("inventory.stocktake.report.event", {
    date: format.dateTime(date, { dateStyle: "medium", timeStyle: "short" }),
    name: name ?? t("common.unknown"),
  });
}

function pageTexts({ t, format }: I18n) {
  return {
    footer: t("inventory.stocktake.report.printed", {
      date: format.dateTime(new Date(), {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    }),
    pageLabel: (page: number, pages: number) =>
      t("inventory.stocktake.report.page", { page, pages }),
  };
}

/** The list to print for counting; blind ones leave out the system stock. */
export function countListPdf(report: StocktakeReport, i18n: I18n) {
  const { t, format } = i18n;
  const columns: (TableColumn & { value: (line: Line) => string })[] = [
    {
      title: t("inventory.stock.location"),
      width: 38,
      value: (line) => line.location ?? "",
    },
    {
      title: t("inventory.articles.code"),
      width: 28,
      value: (line) => line.code,
    },
    { title: t("inventory.journal.article"), value: (line) => line.name },
    {
      title: t("inventory.articles.unit"),
      width: 17,
      value: (line) => t(`common.unitNames.${line.unit}`),
    },
  ];
  if (!report.blind) {
    columns.push({
      title: t("inventory.stocktake.expected"),
      width: 16,
      align: "right",
      value: (line) => format.number(line.expected),
    });
  }
  columns.push({
    title: t("inventory.stocktake.countedQuantity"),
    width: 30,
    box: true,
    value: () => "",
  });

  return renderTableDocument({
    title: t("inventory.stocktake.report.listTitle"),
    facts: [
      [t("inventory.warehouse"), report.warehouse],
      [
        t("inventory.stocktake.started"),
        event(i18n, report.createdAt, report.createdBy),
      ],
      ...note(report, t),
    ],
    columns,
    rows: report.uncounted.map((line) =>
      columns.map((column) => column.value(line)),
    ),
    signatures: [t("inventory.stocktake.report.signCounted")],
    ...pageTexts(i18n),
  });
}

function note(report: StocktakeReport, t: Translator): [string, string][] {
  return report.comment
    ? [[t("inventory.stocktake.note"), report.comment]]
    : [];
}

/** The protocol of a completed stocktake, to sign and file. */
export function protocolPdf(report: StocktakeReport, i18n: I18n) {
  const { t, format } = i18n;
  const number = (value: number) => format.number(value);
  return renderTableDocument({
    title: t("inventory.stocktake.report.protocolTitle"),
    landscape: true,
    facts: [
      [t("inventory.warehouse"), report.warehouse],
      [
        t("inventory.stocktake.started"),
        event(i18n, report.createdAt, report.createdBy),
      ],
      [
        t("inventory.stocktake.closed"),
        event(i18n, report.closedAt, report.closedBy),
      ],
      [
        t("inventory.stocktake.report.result"),
        t("inventory.stocktake.report.resultText", {
          counted: report.items.length,
          differences: report.items.filter(
            (item) => item.counted !== item.expected,
          ).length,
        }),
      ],
      ...(report.blind
        ? ([
            [
              t("inventory.stocktake.report.method"),
              t("inventory.stocktake.report.blind"),
            ],
          ] as [string, string][])
        : []),
      ...note(report, t),
    ],
    columns: [
      { title: t("inventory.stock.location"), width: 38 },
      { title: t("inventory.articles.code"), width: 28 },
      { title: t("inventory.journal.article") },
      { title: t("inventory.articles.unit"), width: 17 },
      {
        title: t("inventory.stocktake.expected"),
        width: 16,
        align: "right",
      },
      {
        title: t("inventory.stocktake.countedQuantity"),
        width: 18,
        align: "right",
      },
      {
        title: t("inventory.stocktake.difference"),
        width: 20,
        align: "right",
      },
      { title: t("inventory.stocktake.report.countedBy"), width: 38 },
      { title: t("inventory.stocktake.report.countedAt"), width: 30 },
    ],
    rows: report.items.map((item) => [
      item.location ?? "",
      item.code,
      item.name,
      t(`common.unitNames.${item.unit}`),
      number(item.expected),
      number(item.counted),
      format.number(item.counted - item.expected, {
        signDisplay: "exceptZero",
      }),
      item.countedBy ?? t("common.unknown"),
      format.dateTime(item.countedAt, {
        dateStyle: "short",
        timeStyle: "short",
      }),
    ]),
    signatures: [
      t("inventory.stocktake.report.signCounted"),
      t("inventory.stocktake.report.signChecked"),
    ],
    ...pageTexts(i18n),
  });
}

/** The lines of the protocol for a spreadsheet. */
export function protocolCsv(report: StocktakeReport, { t }: Pick<I18n, "t">) {
  const header: CsvValue[] = [
    t("inventory.warehouse"),
    t("inventory.stock.location"),
    t("inventory.articles.code"),
    t("inventory.journal.article"),
    t("inventory.articles.unit"),
    t("inventory.stocktake.expected"),
    t("inventory.stocktake.countedQuantity"),
    t("inventory.stocktake.difference"),
    t("inventory.stocktake.report.countedBy"),
    t("inventory.stocktake.report.countedAt"),
  ];
  const lines = report.items.map((item): CsvValue[] => [
    report.warehouse,
    item.location,
    item.code,
    item.name,
    t(`common.unitNames.${item.unit}`),
    item.expected,
    item.counted,
    item.counted - item.expected,
    item.countedBy,
    localDateTime(item.countedAt),
  ]);
  return toCsv([header, ...lines]);
}
