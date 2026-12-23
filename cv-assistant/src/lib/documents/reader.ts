import { readPdf, type PdfContents } from "./pdf-read";
import type { ContentDoc, FactSnapshot } from "./types";

// Motivation vs Logic:
// Motivation: a page can look right and still be read wrongly, because much application software reads straight across it.
// Logic: the finished PDF is read the simplest way, line by line across each page, and every sentence that should be there is looked for in one piece.

export type ReaderView = { lines: string[]; jumbled: string[]; missing: string[] };

/** Lines at the same height are joined left to right, as software that ignores columns does. */
export function readAcross(pdf: PdfContents): string[] {
  return pdf.pages.flatMap((page) => {
    const rows: Array<{ y: number; parts: PdfContents["pages"][number]["lines"] }> = [];
    for (const line of [...page.lines].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const row = rows[rows.length - 1];
      if (row && line.y - row.y < Math.max(2, line.size * 0.45)) row.parts.push(line);
      else rows.push({ y: line.y, parts: [line] });
    }
    return rows.map((row) => row.parts.sort((a, b) => a.x - b.x).map((part) => part.text.trim()).join("   "));
  });
}

/** Letters and figures only. Some fonts give back a curly apostrophe as a modifier letter, which counts as a letter. */
const squash = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[\u02B9-\u02BF]|[^\p{L}\p{N}]+/gu, "");

/** The sentences and details any version prints, whatever its design. */
export function expectedText(content: ContentDoc, facts: FactSnapshot): string[] {
  const shown = (field: "email" | "phone") => (content.hiddenContacts.includes(field) ? "" : facts[field] || "");
  const written = [content.summary, ...content.experience.flatMap((entry) => entry.bullets), ...content.projects.flatMap((entry) => entry.bullets)].map((block) => block?.text || "");
  return [facts.name, shown("email"), shown("phone"), ...written, ...(content.letter?.paragraphs.map((block) => block.text) || [])].filter((text) => squash(text).length >= 4);
}

export function judgeReading(expected: string[], across: string[], inOrder: string): ReaderView {
  const [flat, stream] = [squash(across.join("\n")), squash(inOrder)];
  const lost = expected.filter((text) => !flat.includes(squash(text)));
  return { lines: across, jumbled: lost.filter((text) => stream.includes(squash(text))), missing: lost.filter((text) => !stream.includes(squash(text))) };
}

export async function readerView(pdf: Uint8Array, content: ContentDoc, facts: FactSnapshot): Promise<ReaderView> {
  const read = await readPdf(pdf);
  return judgeReading(expectedText(content, facts), readAcross(read), read.pages.map((page) => page.text).join("\n"));
}
