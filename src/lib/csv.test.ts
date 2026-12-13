import { describe, expect, it } from "vitest";
import { toCsv } from "~/lib/csv";

describe("CSV export", () => {
  it("writes semicolon-separated rows with BOM and CRLF", () => {
    expect(
      toCsv([
        ["a", 1],
        ["b", null],
      ]),
    ).toBe("﻿a;1\r\nb;\r\n");
  });

  it("quotes separators, quotes and line breaks", () => {
    expect(toCsv([['say "hi"; bye', "two\nlines"]])).toBe(
      '﻿"say ""hi""; bye";"two\nlines"\r\n',
    );
  });

  it("defuses text that a spreadsheet would run as a formula", () => {
    expect(toCsv([["=HYPERLINK()", "@cmd", "+1", "-x"]])).toBe(
      "﻿'=HYPERLINK();'@cmd;'+1;'-x\r\n",
    );
    // numbers stay numbers
    expect(toCsv([[-3]])).toBe("﻿-3\r\n");
  });
});
