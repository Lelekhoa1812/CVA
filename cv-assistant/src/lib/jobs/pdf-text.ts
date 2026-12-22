import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** The text an applicant tracking system would read from a PDF: its text layer only, in order. */
export async function pdfText(bytes: Uint8Array) {
  const task = getDocument({ data: bytes, useSystemFonts: true });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let index = 1; index <= Math.min(pdf.numPages, 12); index++) {
      const content = await (await pdf.getPage(index)).getTextContent();
      pages.push(content.items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join(" "));
    }
    return pages.join("\n");
  } finally {
    await task.destroy();
  }
}
