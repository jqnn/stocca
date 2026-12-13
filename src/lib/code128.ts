/**
 * Code 128 barcode encoder (ISO/IEC 15417). Returns the bar/space widths in
 * modules, ready to be drawn. Digit runs use code set C (two digits per
 * symbol, a shorter barcode for codes like "IT-00042"), everything else code
 * set B (printable ASCII).
 */

/** Widths of bar, space, bar, space, bar, space for symbol values 0–106. */
// prettier-ignore
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213",
  "122312", "132212", "221213", "221312", "231212", "112232", "122132",
  "122231", "113222", "123122", "123221", "223211", "221132", "221231",
  "213212", "223112", "312131", "311222", "321122", "321221", "312212",
  "322112", "322211", "212123", "212321", "232121", "111323", "131123",
  "131321", "112313", "132113", "132311", "211313", "231113", "231311",
  "112133", "112331", "132131", "113123", "113321", "133121", "313121",
  "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111",
  "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114",
  "413111", "241112", "134111", "111242", "121142", "121241", "114212",
  "124112", "124211", "411212", "421112", "421211", "212141", "214121",
  "412121", "111143", "111341", "131141", "114113", "114311", "411113",
  "411311", "113141", "114131", "311141", "411131", "211412", "211214",
  "211232", "2331112",
] as const;

const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const CODE_C = 99;
const STOP = 106;

export class Code128Error extends Error {}

/** Whether `text` can be encoded (printable ASCII only). */
export function isCode128Encodable(text: string) {
  return text.length > 0 && /^[\x20-\x7e]+$/.test(text);
}

/** Length of the digit run starting at `index`. */
function digitsAt(text: string, index: number) {
  let end = index;
  while (
    end < text.length &&
    text.charCodeAt(end) >= 48 &&
    text.charCodeAt(end) <= 57
  ) {
    end++;
  }
  return end - index;
}

/** Symbol values of `text`, including start, check symbol and stop. */
export function encodeCode128(text: string): number[] {
  if (!isCode128Encodable(text)) {
    throw new Code128Error("Code 128 encodes printable ASCII only");
  }
  const values: number[] = [];
  let set: "B" | "C";
  let index = 0;

  // start in C when the code begins with 4+ digits (or is all digits, even)
  const leading = digitsAt(text, 0);
  if (leading >= 4 && leading % 2 === 0) {
    set = "C";
    values.push(START_C);
  } else {
    set = "B";
    values.push(START_B);
  }

  while (index < text.length) {
    const run = digitsAt(text, index);
    if (set === "B" && run >= 4) {
      // an odd run keeps its first digit in B
      if (run % 2 === 1) {
        values.push(text.charCodeAt(index) - 32);
        index++;
      }
      values.push(CODE_C);
      set = "C";
      continue;
    }
    if (set === "C") {
      if (run >= 2) {
        values.push(Number(text.slice(index, index + 2)));
        index += 2;
        continue;
      }
      values.push(CODE_B);
      set = "B";
      continue;
    }
    values.push(text.charCodeAt(index) - 32);
    index++;
  }

  const checksum =
    values.reduce(
      (sum, value, position) => sum + value * (position === 0 ? 1 : position),
      0,
    ) % 103;
  values.push(checksum, STOP);
  return values;
}

/**
 * Module widths of the whole symbol, alternating bar and space and starting
 * with a bar. Quiet zones are not included.
 */
export function code128Widths(text: string): number[] {
  return encodeCode128(text).flatMap((value) =>
    [...PATTERNS[value]!].map(Number),
  );
}

/** Total width of the symbol in modules (without quiet zones). */
export function code128Modules(text: string) {
  return code128Widths(text).reduce((sum, width) => sum + width, 0);
}
