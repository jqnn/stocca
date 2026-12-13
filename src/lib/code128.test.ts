import { describe, expect, it } from "vitest";
import { BitArray, Code128Reader } from "@zxing/library";
import {
  code128Modules,
  code128Widths,
  encodeCode128,
  isCode128Encodable,
} from "~/lib/code128";

/** Draws the symbol into one scan line and decodes it with ZXing. */
function decode(text: string) {
  const widths = code128Widths(text);
  const quiet = 10;
  const row = new BitArray(code128Modules(text) + 2 * quiet);
  let x = quiet;
  widths.forEach((width, index) => {
    if (index % 2 === 0) {
      for (let i = 0; i < width; i++) row.set(x + i);
    }
    x += width;
  });
  return new Code128Reader().decodeRow(0, row, new Map()).getText();
}

describe("Code 128", () => {
  it.each([
    "IT-00042",
    "IT-1",
    "A",
    "1234",
    "12345",
    "0000000001",
    "LAGER-2026-0815",
    "abc xyz ~!",
    "X1234567Y",
  ])("round-trips %s through a decoder", (text) => {
    expect(decode(text)).toBe(text);
  });

  it("uses code set C for digit runs", () => {
    // start B, I, T, -, 0 (odd digit in B), code C, 00, 42, check, stop
    expect(encodeCode128("IT-00042")).toHaveLength(10);
    // start C, 12, 34, check, stop
    expect(encodeCode128("1234")).toEqual([
      105,
      12,
      34,
      expect.any(Number),
      106,
    ]);
  });

  it("every symbol is 11 modules wide (stop: 13)", () => {
    const values = encodeCode128("IT-00042");
    expect(code128Modules("IT-00042")).toBe((values.length - 1) * 11 + 13);
  });

  it("rejects text outside printable ASCII", () => {
    expect(isCode128Encodable("Größe")).toBe(false);
    expect(isCode128Encodable("")).toBe(false);
    expect(() => encodeCode128("ä")).toThrow();
  });
});
