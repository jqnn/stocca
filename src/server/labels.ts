/**
 * Label PDFs: an A4 sheet with a grid of labels, or one label per page for
 * label printers. Each label shows the article name, a Code 128 barcode and
 * the code in plain text. Sizes come from the admin settings (millimetres).
 */
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import type { Settings } from "~/lib/settings";
import { code128Widths } from "~/lib/code128";

const MM = 72 / 25.4;
const A4 = { width: 210, height: 297 };
/** Light space left and right of the bars that scanners need. */
const QUIET_MODULES = 10;

export type LabelItem = { code: string; name: string };
export type LabelLayout = Pick<
  Settings,
  | "labelSheetColumns"
  | "labelSheetRows"
  | "labelSheetWidth"
  | "labelSheetHeight"
  | "labelSheetMarginTop"
  | "labelSheetMarginLeft"
  | "labelSheetGapX"
  | "labelSheetGapY"
  | "labelSingleWidth"
  | "labelSingleHeight"
>;

/** Replaces characters the standard PDF font cannot show. */
function printable(font: PDFFont, text: string) {
  const supported = new Set(font.getCharacterSet());
  return [...text.normalize("NFC")]
    .map((char) => (supported.has(char.codePointAt(0)!) ? char : "?"))
    .join("");
}

/** Splits `text` into at most `maxLines` lines that fit `width` (points). */
function wrap(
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

function drawLabel(
  page: PDFPage,
  fonts: { regular: PDFFont; bold: PDFFont },
  item: LabelItem,
  box: { x: number; y: number; width: number; height: number },
  border: boolean,
) {
  const black = rgb(0, 0, 0);
  if (border) {
    page.drawRectangle({
      ...box,
      borderColor: rgb(0.75, 0.75, 0.75),
      borderWidth: 0.3,
    });
  }

  const pad = Math.min(2.5 * MM, box.height * 0.08);
  const inner = {
    x: box.x + pad,
    y: box.y + pad,
    width: box.width - 2 * pad,
    height: box.height - 2 * pad,
  };

  // article name, up to two lines
  const nameSize = Math.max(5, Math.min(11, box.height * 0.13));
  const nameLines = wrap(
    fonts.bold,
    printable(fonts.bold, item.name),
    nameSize,
    inner.width,
    box.height > 22 * MM ? 2 : 1,
  );
  let top = inner.y + inner.height;
  for (const line of nameLines) {
    top -= nameSize;
    page.drawText(line, {
      x: inner.x,
      y: top,
      size: nameSize,
      font: fonts.bold,
      color: black,
    });
    top -= nameSize * 0.2;
  }

  // code in plain text at the bottom
  const codeSize = Math.max(5, Math.min(9, box.height * 0.11));
  const code = printable(fonts.regular, item.code);
  const codeWidth = fonts.regular.widthOfTextAtSize(code, codeSize);
  page.drawText(code, {
    x: inner.x + (inner.width - codeWidth) / 2,
    y: inner.y,
    size: codeSize,
    font: fonts.regular,
    color: black,
  });

  // barcode in between
  const barTop = top - nameSize * 0.3;
  const barBottom = inner.y + codeSize * 1.3;
  const barHeight = barTop - barBottom;
  if (barHeight <= 2) return;
  const widths = code128Widths(item.code);
  const modules = widths.reduce((sum, width) => sum + width, 0);
  // at most 0.5 mm per module: wider bars do not scan better
  const moduleWidth = Math.min(
    0.5 * MM,
    inner.width / (modules + 2 * QUIET_MODULES),
  );
  let x = inner.x + (inner.width - modules * moduleWidth) / 2;
  widths.forEach((width, index) => {
    if (index % 2 === 0) {
      page.drawRectangle({
        x,
        y: barBottom,
        width: width * moduleWidth,
        height: barHeight,
        color: black,
      });
    }
    x += width * moduleWidth;
  });
}

/**
 * Renders the labels. On sheets, `start` is the first free position
 * (1-based, row by row), so partly used sheets can be used up.
 */
export async function renderLabels(
  items: LabelItem[],
  layout: LabelLayout,
  format: "sheet" | "single",
  { start = 1, border = false }: { start?: number; border?: boolean } = {},
) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("stocca labels");
  pdf.setCreator("stocca");
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };

  if (format === "single") {
    const width = layout.labelSingleWidth * MM;
    const height = layout.labelSingleHeight * MM;
    for (const item of items) {
      const page = pdf.addPage([width, height]);
      drawLabel(page, fonts, item, { x: 0, y: 0, width, height }, border);
    }
    return pdf.save();
  }

  const columns = layout.labelSheetColumns;
  const perPage = columns * layout.labelSheetRows;
  const pageHeight = A4.height * MM;
  let page: PDFPage | null = null;
  items.forEach((item, index) => {
    const position = start - 1 + index;
    const slot = position % perPage;
    if (!page || slot === 0) page = pdf.addPage([A4.width * MM, pageHeight]);
    const column = slot % columns;
    const row = Math.floor(slot / columns);
    const width = layout.labelSheetWidth * MM;
    const height = layout.labelSheetHeight * MM;
    const left =
      (layout.labelSheetMarginLeft +
        column * (layout.labelSheetWidth + layout.labelSheetGapX)) *
      MM;
    const top =
      (layout.labelSheetMarginTop +
        row * (layout.labelSheetHeight + layout.labelSheetGapY)) *
      MM;
    drawLabel(
      page,
      fonts,
      item,
      { x: left, y: pageHeight - top - height, width, height },
      border,
    );
  });
  return pdf.save();
}
