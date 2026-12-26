/**
 * Building blocks of the PDFs stocca makes: text in the standard fonts, and
 * documents with a table that runs over as many pages as it needs.
 */
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";

/** Points per millimetre. */
export const MM = 72 / 25.4;
/** Millimetres. */
export const A4 = { width: 210, height: 297 };

const characterSets = new WeakMap<PDFFont, Set<number>>();

/** Replaces characters the standard PDF font cannot show. */
export function printable(font: PDFFont, text: string) {
  let supported = characterSets.get(font);
  if (!supported) {
    supported = new Set(font.getCharacterSet());
    characterSets.set(font, supported);
  }
  return [...text.normalize("NFC")]
    .map((char) => (supported.has(char.codePointAt(0)!) ? char : "?"))
    .join("");
}

/** Splits `text` into at most `maxLines` lines that fit `width` (points). */
export function wrap(
  font: PDFFont,
  text: string,
  size: number,
  width: number,
  maxLines: number,
) {
  const fits = (value: string) => font.widthOfTextAtSize(value, size) <= width;
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  const truncated =
    lines.length === maxLines && lines.join(" ").length < text.length;

  // shorten the last line (or a single long word) with an ellipsis
  return lines.map((value, index) => {
    const last = index === lines.length - 1;
    if (fits(value) && !(last && truncated)) return value;
    let cut = value;
    while (cut.length > 1 && !fits(`${cut}…`)) cut = cut.slice(0, -1);
    return `${cut}…`;
  });
}

/** Shows the PDF in the browser instead of downloading it. */
export function pdfResponse(pdf: Uint8Array, filename: string) {
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export type TableColumn = {
  title: string;
  /** Millimetres; columns without a width share what is left. */
  width?: number;
  align?: "right";
  /** An empty box to write into instead of a value. */
  box?: boolean;
};

export type TableDocument = {
  title: string;
  /** Label and value lines above the table. */
  facts: [label: string, value: string][];
  columns: TableColumn[];
  /** One text per column; boxes ignore theirs. */
  rows: string[][];
  landscape?: boolean;
  /** Labels of lines to sign below the table. */
  signatures?: string[];
  /** Bottom left of every page. */
  footer: string;
  /** Bottom right of every page. */
  pageLabel: (page: number, pages: number) => string;
};

const MARGIN = 14 * MM;
const PAD_X = 1.5 * MM;
const PAD_Y = 1.4 * MM;
const TEXT = 8.5;
const LINE = TEXT * 1.25;
/** Room for the footer and, below the table, for the signatures. */
const FOOTER = 10 * MM;
const SIGNATURES = 26 * MM;
/** Lines a table cell may take before its text is cut. */
const CELL_LINES = 3;

const black = rgb(0, 0, 0);
const grey = rgb(0.4, 0.4, 0.4);
const rule = rgb(0.8, 0.8, 0.8);
const shade = rgb(0.94, 0.94, 0.94);

/** An A4 document with a table; its header repeats on every page. */
export async function renderTableDocument(document: TableDocument) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(document.title);
  pdf.setCreator("stocca");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const short = A4.width * MM;
  const long = A4.height * MM;
  const size: [number, number] = document.landscape
    ? [long, short]
    : [short, long];
  const width = size[0] - 2 * MARGIN;
  const bottom = MARGIN + FOOTER;

  const fixed = document.columns.reduce(
    (sum, column) => sum + (column.width ?? 0) * MM,
    0,
  );
  const flexible = document.columns.filter((column) => !column.width).length;
  let left = MARGIN;
  const columns = document.columns.map((column) => {
    const columnWidth = column.width
      ? column.width * MM
      : (width - fixed) / flexible;
    const placed = { ...column, x: left, width: columnWidth };
    left += columnWidth;
    return placed;
  });

  let page: PDFPage;
  /** Everything above this is used. */
  let y = 0;

  const draw = (
    text: string,
    x: number,
    baseline: number,
    { font = regular, textSize = TEXT, color = black } = {},
  ) =>
    page.drawText(printable(font, text), {
      x,
      y: baseline,
      size: textSize,
      font,
      color,
    });

  /** Draws one table row whose cells are already split into lines. */
  const drawCells = (cells: string[][], height: number, font: PDFFont) => {
    columns.forEach((column, index) => {
      cells[index]!.forEach((line, lineIndex) => {
        const x =
          column.align === "right"
            ? column.x +
              column.width -
              PAD_X -
              font.widthOfTextAtSize(line, TEXT)
            : column.x + PAD_X;
        draw(line, x, y - PAD_Y - TEXT * 0.85 - lineIndex * LINE, { font });
      });
    });
    y -= height;
  };

  const split = (font: PDFFont, texts: string[]) =>
    columns.map((column, index) =>
      wrap(
        font,
        printable(font, texts[index] ?? ""),
        TEXT,
        column.width - 2 * PAD_X,
        CELL_LINES,
      ),
    );
  const heightOf = (cells: string[][]) =>
    Math.max(1, ...cells.map((lines) => lines.length)) * LINE + 2 * PAD_Y;

  const header = split(
    bold,
    columns.map((column) => column.title),
  );
  const drawHeader = () => {
    const height = heightOf(header);
    page.drawRectangle({
      x: MARGIN,
      y: y - height,
      width,
      height,
      color: shade,
    });
    drawCells(header, height, bold);
  };
  const addPage = () => {
    page = pdf.addPage(size);
    y = size[1] - MARGIN;
  };

  addPage();
  draw(document.title, MARGIN, y - 14, { font: bold, textSize: 16 });
  y -= 14 + 5 * MM;
  const labelWidth = Math.max(
    ...document.facts.map(([label]) =>
      regular.widthOfTextAtSize(printable(regular, label), TEXT),
    ),
  );
  const valueX = MARGIN + labelWidth + 5 * MM;
  for (const [label, value] of document.facts) {
    draw(label, MARGIN, y - TEXT, { color: grey });
    const lines = wrap(
      regular,
      printable(regular, value),
      TEXT,
      size[0] - MARGIN - valueX,
      8,
    );
    for (const line of lines) {
      draw(line, valueX, y - TEXT);
      y -= LINE * 1.15;
    }
  }
  y -= 4 * MM;
  drawHeader();

  const boxes = columns.filter((column) => column.box);
  for (const row of document.rows) {
    const cells = split(regular, row);
    // a number written by hand needs more room than a printed one
    const height = Math.max(heightOf(cells), boxes.length > 0 ? 9 * MM : 0);
    if (y - height < bottom) {
      addPage();
      drawHeader();
    }
    for (const box of boxes) {
      page!.drawRectangle({
        x: box.x + PAD_X,
        y: y - height + 1 * MM,
        width: box.width - 2 * PAD_X,
        height: height - 2 * MM,
        borderColor: grey,
        borderWidth: 0.6,
      });
    }
    drawCells(cells, height, regular);
    page!.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN + width, y },
      thickness: 0.4,
      color: rule,
    });
  }

  if (document.signatures?.length) {
    if (y - SIGNATURES < bottom) addPage();
    y -= SIGNATURES - 6 * MM;
    const gap = 12 * MM;
    const lineWidth = Math.min(
      85 * MM,
      (width - gap * (document.signatures.length - 1)) /
        document.signatures.length,
    );
    document.signatures.forEach((label, index) => {
      const x = MARGIN + index * (lineWidth + gap);
      page.drawLine({
        start: { x, y },
        end: { x: x + lineWidth, y },
        thickness: 0.6,
        color: black,
      });
      draw(label, x, y - TEXT - 1 * MM, { color: grey, textSize: 7.5 });
    });
  }

  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    page = current;
    const label = document.pageLabel(index + 1, pages.length);
    draw(document.footer, MARGIN, MARGIN, { color: grey, textSize: 7.5 });
    draw(
      label,
      size[0] -
        MARGIN -
        regular.widthOfTextAtSize(printable(regular, label), 7.5),
      MARGIN,
      { color: grey, textSize: 7.5 },
    );
  });
  return pdf.save();
}
