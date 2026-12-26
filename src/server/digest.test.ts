import { describe, expect, it } from "vitest";
import { localDate } from "~/lib/local-day";
import { isDigestDue, renderDigest } from "~/server/digest";

describe("low-stock digest", () => {
  const at = (hours: number, minutes = 0) =>
    new Date(2026, 11, 13, hours, minutes);

  it("is due once per day, from the configured time on", () => {
    expect(isDigestDue("07:00", null, at(6, 59))).toBe(false);
    expect(isDigestDue("07:00", null, at(7, 0))).toBe(true);
    expect(isDigestDue("07:00", null, at(18))).toBe(true);
    const today = { date: localDate(at(7)), at: "", sent: 1, failed: 0 };
    expect(isDigestDue("07:00", today, at(8))).toBe(false);
    const yesterday = { ...today, date: "2026-12-12" };
    expect(isDigestDue("07:00", yesterday, at(7, 5))).toBe(true);
  });

  it("formats local dates", () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });

  const row = {
    quantity: 1,
    minQuantity: 5,
    targetQuantity: 10,
    needed: true,
    missing: 4,
    suggestion: 9,
    reserved: 0,
    location: null,
    orderedQuantity: null,
    orderedAt: null,
    orderedBy: null,
    article: {
      id: 1,
      code: "IT-00001",
      name: "Toner & drum",
      unit: "PIECE" as const,
      supplier: "ACME",
      orderUrl: null,
      manufacturer: null,
      manufacturerNumber: null,
    },
  };

  it("lists the articles per warehouse and escapes HTML", () => {
    const mail = renderDigest("Lena", [
      { warehouse: "Main <store>", rows: [row] },
    ]);
    expect(mail.subject).toContain("1");
    expect(mail.text).toContain("IT-00001 Toner & drum");
    expect(mail.text).toContain("Vorschlag: 9 bestellen");
    expect(mail.text).toContain("Main <store>:");
    expect(mail.html).toContain("Main &lt;store&gt;");
    expect(mail.html).toContain("Toner &amp; drum");
    expect(mail.html).not.toContain("<store>");
    expect(mail.text).not.toContain("reserviert");
  });

  it("names the reserved part, so 4 of at least 3 makes sense", () => {
    const mail = renderDigest("Lena", [
      {
        warehouse: "Main",
        rows: [
          {
            ...row,
            quantity: 4,
            reserved: 2,
            minQuantity: 3,
            targetQuantity: 6,
            missing: 1,
            suggestion: 4,
          },
        ],
      },
    ]);
    const line =
      "4 (davon 2 reserviert) von mindestens 3 Stk., Vorschlag: 4 bestellen";
    expect(mail.text).toContain(line);
    expect(mail.html).toContain(line);
  });
});
