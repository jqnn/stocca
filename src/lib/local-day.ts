/** Calendar days in the local time zone, written as "YYYY-MM-DD". */

/** The local day of a moment, e.g. "2026-12-13". */
export function localDate(at: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Start of a local day, or of the one `plusDays` later. */
export function localDay(day: string, plusDays = 0) {
  const [year, month, date] = day.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(year, month - 1, date + plusDays);
}
