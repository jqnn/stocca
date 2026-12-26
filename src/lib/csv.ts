/**
 * CSV for spreadsheet programs: semicolon-separated (what Excel expects in
 * German locales), UTF-8 with BOM, CRLF line ends.
 */
export type CsvValue = string | number | null | undefined;

function cell(value: CsvValue) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);
  // text starting like a formula is not run by the spreadsheet
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(rows: CsvValue[][]) {
  return `﻿${rows.map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}

/** Server-local "YYYY-MM-DD HH:MM:SS", which spreadsheets read as a date. */
export function localDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function csvResponse(csv: string, filename: string) {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
