import { buildPage, type BoundPage } from "./bind";
import { withChromium } from "./browser";
import { checkLayout, checkPages, checkText, lastPageFill, report } from "./checks";
import { undrawable } from "./fonts";
import { pdfToImages, readPdf, type PageImage, type PdfContents } from "./pdf-read";
import type { CheckIssue, CheckReport, ContentDoc, Design, FactSnapshot, RenderEngine } from "./types";

export type Rendered = { pdf: Buffer; images: PageImage[]; checks: CheckReport; engine: RenderEngine; fit: number };
export type RenderRequest = { design: Design; content: ContentDoc; facts: FactSnapshot; maxPages: number | null; signal?: AbortSignal };

/** Print attempts inside one render, all in the same browser. Each takes a fraction of a second. */
const MAX_PRINTS = 7;

/**
 * Prints the document, adjusting size and spacing within limits until it fits the page target, then checks the finished PDF.
 * A one-page document with a lot of empty space is opened up a little; one that is too long is tightened.
 */
export async function renderDesigned({ design, content, facts, maxPages, signal }: RenderRequest): Promise<Rendered> {
  const first = await buildPage(design, content, facts, 0);
  const missing = undrawable(first.text);
  if (missing.length) throw new UndrawableText(missing);
  type Attempt = { level: number; built: BoundPage; pdf: Buffer; contents: PdfContents };
  const chosen = await withChromium(design.page, signal, async (session) => {
    let prints = 0;
    let shown = NaN;
    const attempt = async (level: number): Promise<Attempt> => {
      signal?.throwIfAborted();
      prints += 1;
      shown = level;
      const built = level === 0 ? first : await buildPage(design, content, facts, level);
      const { pdf } = await session.print(built.html);
      return { level, built, pdf, contents: await readPdf(pdf) };
    };
    const natural = await attempt(0);
    let best = natural;
    const target = maxPages ?? (content.kind === "letter" ? 1 : null);
    const pages = natural.contents.pageCount;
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
    } else if (pages > 1 && lastPageFill(natural.contents) < 0.35) {
      for (const level of [1, 2, 3]) { const next = await attempt(level); if (next.contents.pageCount < pages) { best = next; break; } }
    } else if (pages === 1 && lastPageFill(natural.contents) < (content.kind === "letter" ? 0.55 : 0.8)) {
      for (const level of content.kind === "letter" ? [-1] : [-3, -2, -1]) { const next = await attempt(level); if (next.contents.pageCount === 1 && lastPageFill(next.contents) < 0.97) { best = next; break; } }
    }
    // Measure the version that was chosen, which may not be the last one shown.
    if (shown !== best.level) best = await attempt(best.level);
    const { measure } = await session.print(best.built.html);
    return { ...best, measured: await measure() };
  });
  const layout = checkLayout(chosen.measured);
  const issues: CheckIssue[] = [
    ...checkPages({ expected: chosen.built.expected, pdf: chosen.contents, bytes: chosen.pdf.length, size: design.page, maxPages: maxPages ?? (content.kind === "letter" ? 1 : null) }),
    ...layout.issues, ...checkText(chosen.built.expected, chosen.contents, design.columns),
  ];
  return { pdf: chosen.pdf, images: await pdfToImages(chosen.pdf), checks: report(issues, chosen.contents, layout.bodySizePt), engine: "designed", fit: chosen.level };
}

export class UndrawableText extends Error {
  constructor(readonly characters: string[]) {
    super(`Some characters cannot be printed yet: ${characters.slice(0, 8).join(" ")}`);
  }
}
