/** Reads back the text a PDF made with pdf-lib shows, for tests. */
import { decodePDFRawStream, PDFDocument, PDFRawStream } from "pdf-lib";

/** The drawn texts of every page, in drawing order. */
export async function pdfTexts(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  // the standard fonts are drawn as WinAnsi, written as hex strings
  const winAnsi = new TextDecoder("windows-1252");
  return pdf.getPages().map((page) => {
    const contents = page.node.normalizedEntries().Contents;
    const texts: string[] = [];
    for (let index = 0; index < (contents?.size() ?? 0); index++) {
      const stream = contents!.lookup(index);
      if (!(stream instanceof PDFRawStream)) continue;
      const code = winAnsi.decode(decodePDFRawStream(stream).decode());
      for (const [, hex] of code.matchAll(/<([0-9A-Fa-f]*)> Tj/g)) {
        texts.push(winAnsi.decode(Buffer.from(hex!, "hex")));
      }
    }
    return texts;
  });
}
