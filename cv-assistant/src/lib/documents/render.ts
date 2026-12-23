import { PDFDocument } from "pdf-lib";
import { buildPage, type BoundPage } from "./bind";
import { withChromium } from "./browser";
import { hasSideColumns } from "./layout";
import { checkLayout, checkHoles, checkPages, checkPatterns, checkPicture, checkText, lastPageFill, pagesOfText, report } from "./checks";
import { undrawable } from "./fonts";
import { pdfToImages, readPdf, type PageImage, type PdfContents } from "./pdf-read";
import type { CheckIssue, CheckReport, ContentDoc, Design, FactSnapshot, RenderEngine } from "./types";

export type Rendered = { pdf: Buffer; images: PageImage[]; checks: CheckReport; engine: RenderEngine; fit: number };
export type RenderRequest = { design: Design; content: ContentDoc; facts: FactSnapshot; maxPages: number | null; /** Pages the document had before a restyle. The page is tightened a little to stay within them. */ usual?: number; /** Pages asked for as a length to fill. */ minPages?: number; /** The person's photo as a data address. */ photo?: string; signal?: AbortSignal };

/** Print attempts inside one render, all in the same browser. Each takes a fraction of a second. */
const MAX_PRINTS = 7;

/**
 * Prints the document, adjusting size and spacing within limits until it fits the page target, then checks the finished PDF.
 * A one-page document with a lot of empty space is opened up a little; one that is too long is tightened.
 */
export async function renderDesigned({ design, content, facts, maxPages, usual, minPages, photo, signal }: RenderRequest): Promise<Rendered> {
  const first = await buildPage(design, content, facts, 0, photo);
  const missing = undrawable(first.text);
  if (missing.length) throw new UndrawableText(missing);
  type Attempt = { level: number; built: BoundPage; pdf: Buffer; contents: PdfContents };
  const chosen = await withChromium(design.page, signal, async (session) => {
    let prints = 0;
    const finished = async (built: BoundPage) => built.html(built.needsPanelTop ? (await session.measure(built.html())).panelTop : 0);
    const attempt = async (level: number): Promise<Attempt> => {
      signal?.throwIfAborted();
      prints += 1;
      const built = level === 0 ? first : await buildPage(design, content, facts, level, photo);
      const { pdf } = await session.print(await finished(built));
      return { level, built, pdf, contents: await readPdf(pdf) };
    };
    const natural = await attempt(0);
    let best = natural;
    const target = maxPages ?? (content.kind === "letter" ? 1 : null);
    const pages = natural.contents.pageCount;
    const pinned = Boolean(design.layout?.rows[design.layout.rows.length - 1]?.foot);
    if (target && pages > target) {
      const tightest = await attempt(5);
      best = tightest;
      if (tightest.contents.pageCount <= target) {
        let low = 0;
        let high = 5;
        while (high - low > 1 && prints < MAX_PRINTS) {
          const middle = Math.ceil((low + high) / 2);
          const next = await attempt(middle);
          if (next.contents.pageCount <= target) { best = next; high = middle; } else low = middle;
        }
      }
    } else if (minPages && pages < minPages) {
      for (const level of [-2, -3, -4]) { const next = await attempt(level); best = next.contents.pageCount <= minPages ? next : best; if (next.contents.pageCount >= minPages) break; }
      if (best.contents.pageCount < minPages) best = natural;
    } else if (pages > 1 && (lastPageFill(natural.contents) < 0.35 || pagesOfText(natural.contents) < pages - 1 + 0.25 || (usual && pages > usual))) {
      for (const level of usual && pages > usual ? [2, 4] : lastPageFill(natural.contents) < 0.15 ? [2, 4, 5] : [1, 2, 3]) { const next = await attempt(level); if (next.contents.pageCount < pages) { best = next; break; } }
    } else if (pages === 1 && lastPageFill(natural.contents, pinned) < (content.kind === "letter" ? 0.55 : 0.8)) {
      for (const level of content.kind === "letter" ? [-1] : [-3, -2, -1]) { const next = await attempt(level); if (next.contents.pageCount === 1 && lastPageFill(next.contents, pinned) < 0.97) { best = next; break; } }
    }
    return { ...best, measured: await session.measure(await finished(best.built)) };
  });
  const layout = checkLayout(chosen.measured);
  const images = await pdfToImages(chosen.pdf, undefined, Boolean(design.layout));
  const sideBySide = design.layout ? hasSideColumns(design.layout) : design.columns === 2;
  const issues: CheckIssue[] = [
    ...checkPages({ expected: chosen.built.expected, pdf: chosen.contents, bytes: chosen.pdf.length, size: design.page, maxPages: maxPages ?? (content.kind === "letter" ? 1 : null) }),
    ...layout.issues, ...checkText(chosen.built.expected, chosen.contents, sideBySide ? 2 : 1, chosen.built.running), ...(design.layout ? [...checkPicture(images, chosen.contents), ...checkPatterns(design.layout.shapes, chosen.contents), ...(content.kind === "resume" ? checkHoles(chosen.measured, chosen.contents, chosen.built.needsPanelTop) : [])] : []),
  ];
  return { pdf: await signed(chosen.pdf, facts, content.kind), images: images.map(({ png, width, height }) => ({ png, width, height })), checks: report(issues, chosen.contents, layout.bodySizePt), engine: "designed", fit: chosen.level };
}

/** Names the person and the kind of document in the file's details. Chromium writes only the title. */
async function signed(pdf: Buffer, facts: FactSnapshot, kind: ContentDoc["kind"]): Promise<Buffer> {
  try {
    const file = await PDFDocument.load(pdf, { updateMetadata: false });
    if (facts.name) file.setAuthor(facts.name);
    file.setSubject(kind === "letter" ? "Cover letter" : "Resume");
    return Buffer.from(await file.save());
  } catch { return pdf; }
}

export class UndrawableText extends Error {
  constructor(readonly characters: string[]) {
    super(`Some characters cannot be printed yet: ${characters.slice(0, 8).join(" ")}`);
  }
}
