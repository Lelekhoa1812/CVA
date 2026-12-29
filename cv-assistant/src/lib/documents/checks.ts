import type { Shape } from "./layout";
import type { Expected } from "./bind";
import type { Measure } from "./browser";
import { contrast, type Rgb } from "./colour";
import { MAX_TRACKING_EM } from "./sanitise";
import type { PageImage, PdfContents } from "./pdf-read";
import { LIMITS, MIN_CONTACT_PT, type CheckIssue, type CheckReport } from "./types";
import { PAGE_MM } from "./bind";
import type { PageSize } from "./types";

// Motivation vs Logic:
// Motivation: published studies show vision models miss many layout faults, so a picture review cannot be the gate.
// Logic: everything that can be measured is measured from the finished PDF and the laid-out page. Only a page with no blocking issue is published.

export const MIN_BODY_PT = 9.5;
export const MIN_ANY_PT = 8;

// Some fonts draw a curly apostrophe with the letter form of the same mark, which would count as an extra letter.
const fold = (value: string) => value.normalize("NFKC").replace(/[\u02B0-\u02FF]/g, "'").toLowerCase().replace(/ß/g, "ss");
const squash = (value: string) => fold(value).replace(/[^\p{L}\p{N}]/gu, "");
const tokens = (value: string) => fold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** A word this long cannot sit on one line, so it has to wrap. It is accepted when every letter is there in order. */
const LONGER_THAN_A_LINE = 45;
const quote = (value: string) => `"${value.replace(/\s+/g, " ").slice(0, 70)}${value.length > 70 ? "..." : ""}"`;

/** Lines that appear once can be followed on each page. Repeated titles and places cannot. */
function uniquePageOrder(wanted: string[], pages: string[], found: string): boolean {
  const unique = wanted.filter((item) => found.split(item).length === 2);
  if (!unique.length) return false;
  for (const page of pages) {
    let at = 0;
    for (const item of unique) {
      if (!page.includes(item)) continue;
      const next = page.indexOf(item, at);
      if (next < 0) return false;
      at = next + item.length;
    }
  }
  return true;
}

export function checkText(expected: Expected[], pdf: PdfContents, columns: 1 | 2, running: { name: string } | null = null): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const raw = pdf.pages.map((page) => page.text).join("\n");
  // The name and page number in the margin come out first or last on each page. They are ours, so they are taken out before comparing.
  const pages = pdf.pages.map((page, index) => { const text = squash(page.text); const own = running ? squash(`${running.name} Page ${index + 1}`) : ""; const at = own ? (text.startsWith(own) ? 0 : text.endsWith(own) ? text.length - own.length : text.indexOf(own)) : -1; return at < 0 ? text : text.slice(0, at) + text.slice(at + own.length); });
  const found = pages.join("");
  const wanted = expected.map((item) => squash(item.text)).filter(Boolean);
  if (found !== wanted.join("")) {
    const missing = expected.filter((item) => squash(item.text) && !found.includes(squash(item.text)));
    for (const item of missing.slice(0, 3)) issues.push({ code: "missing_text", blocking: true, message: `${quote(item.text)} cannot be read back from the PDF.` });
    if (!missing.length) {
      let at = 0;
      let ordered = true;
      for (const item of wanted) { const next = found.indexOf(item, at); if (next < 0) { ordered = false; break; } at = next + item.length; }
      // Side by side text that runs over a page is read one page at a time, which is expected.
      const pageOrdered = columns === 2 && uniquePageOrder(wanted, pages, found);
      if (!ordered && !pageOrdered) issues.push({ code: "reading_order", blocking: true, message: "Software reads the text in a different order from the page." });
    }
    const extra = found.length - wanted.join("").length;
    if (extra > 0) issues.push({ code: "added_text", blocking: true, message: `The PDF contains ${extra} letters or digits that are not in your content.` });
  }
  // Letters spread apart, or two words run together, pass the comparison above but not a reader looking for whole words.
  const words = new Set(tokens(raw));
  const broken = [...new Set(expected.filter((item) => item.role !== "contact").flatMap((item) => tokens(item.text)))].filter((item) => item.length > 2 && !words.has(item) && !(item.length > LONGER_THAN_A_LINE && found.includes(item)));
  if (broken.length) issues.push({ code: "missing_text", blocking: broken.length > 2 || expected.some((item) => ["name", "title"].includes(item.role) && tokens(item.text).some((part) => broken.includes(part))), message: `These words are broken up when software reads the PDF: ${broken.slice(0, 5).join(", ")}.` });
  return issues;
}

export function checkLayout(measure: Measure): { issues: CheckIssue[]; bodySizePt: number } {
  const issues: CheckIssue[] = [];
  for (const text of measure.overflow.slice(0, 3)) issues.push({ code: "overflow", blocking: true, message: `${text ? quote(text) : "The artwork or empty space in a column"} runs past the edge of its space.` });
  const visible = measure.leaves.filter((leaf) => leaf.text.trim());
  for (const leaf of visible.filter((item) => item.hidden).slice(0, 3)) issues.push({ code: "hidden_text", blocking: true, message: `${quote(leaf.text)} is hidden.` });
  const body = visible.filter((leaf) => leaf.role === "wording");
  const bodySizePt = Math.round(Math.min(...(body.length ? body : visible).map((leaf) => leaf.size)) * 100) / 100;
  if (body.length && bodySizePt < MIN_BODY_PT - 0.05) issues.push({ code: "small_body", blocking: true, message: `Body text is ${bodySizePt} pt. The minimum is ${MIN_BODY_PT} pt.` });
  const floor = (leaf: { role?: string | null }) => (leaf.role === "contact" ? MIN_CONTACT_PT : MIN_ANY_PT);
  const small = visible.filter((leaf) => leaf.size < floor(leaf) - 0.05).sort((a, b) => a.size - b.size)[0];
  if (small) issues.push({ code: "small_text", blocking: true, message: `${quote(small.text)} is ${small.size.toFixed(1)} pt. The minimum is ${floor(small)} pt.` });
  const spread = visible.find((leaf) => leaf.tracking > MAX_TRACKING_EM + 0.005);
  if (spread) issues.push({ code: "letter_spacing", blocking: true, message: `The letters of ${quote(spread.text)} are spaced too far apart for software to read.` });
  const faint = visible.map((leaf) => ({ leaf, ratio: contrast(leaf.colour as Rgb, leaf.background as Rgb) })).filter(({ leaf, ratio }) => ratio < (leaf.size >= 18 ? 3 : 4.5)).sort((a, b) => a.ratio - b.ratio);
  if (faint.length) issues.push({ code: "contrast", blocking: true, message: `${quote(faint[0].leaf.text)} is too faint (contrast ${faint[0].ratio.toFixed(1)} to 1, needs ${faint[0].leaf.size >= 18 ? 3 : 4.5}).` });
  const boxes = visible.flatMap((leaf, index) => leaf.rects.map((rect) => ({ rect, index, text: leaf.text, size: leaf.size })));
  outer: for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (boxes[i].index === boxes[j].index) continue;
      const [a, b] = [boxes[i].rect, boxes[j].rect];
      const across = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
      const down = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      // Line boxes are taller than letters, so a small vertical overlap is normal.
      if (across > 2 && down > Math.min(a[3] - a[1], b[3] - b[1]) * 0.35) { issues.push({ code: "overlap", blocking: true, message: `${quote(boxes[i].text)} overlaps ${quote(boxes[j].text)}.` }); break outer; }
    }
  }
  return { issues, bodySizePt };
}

/**
 * Reads the finished picture. Each line of text must stand out from what is really behind it, whichever shape or panel that is, and no page may
 * have a large hole in it.
 */
export function checkPicture(images: PageImage[], pdf: PdfContents): CheckIssue[] {
  const issues: CheckIssue[] = [];
  images.forEach((image, index) => {
    const page = pdf.pages[index];
    const { pixels, width, height } = image;
    if (!page || !pixels) return;
    const scale = width / page.width;
    let crossed = false;
    for (const line of page.lines) {
      const [left, right] = [Math.max(0, Math.floor(line.x * scale)), Math.min(width, Math.ceil(line.right * scale))];
      const [top, bottom] = [Math.max(0, Math.floor((line.y - line.size * 0.72) * scale)), Math.min(height, Math.ceil((line.y + line.size * 0.1) * scale))];
      // Read in short stretches, because a line can start on paper and run on over a shape.
      const stretch = Math.max(12, Math.round(line.size * 2.2 * scale));
      const grounds: Rgb[] = [];
      let faint = false;
      let read = false;
      for (let from = left; from < right && !faint; from += stretch) {
        const to = right - from < stretch * 1.5 ? right : from + stretch;
        const colours = new Map<number, number>();
        let total = 0;
        for (let y = top; y < bottom; y += 1) for (let x = from; x < to; x += 1) { const at = (y * width + x) * 4; const key = ((pixels[at] >> 4) << 8) | ((pixels[at + 1] >> 4) << 4) | (pixels[at + 2] >> 4); colours.set(key, (colours.get(key) ?? 0) + 1); total += 1; }
        if (total >= 40) {
          const list = [...colours].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ n, colour: [((key >> 8) & 15) * 17, ((key >> 4) & 15) * 17, (key & 15) * 17] as Rgb }));
          const ground = list[0].colour;
          const marks = list.filter((item) => contrast(item.colour, ground) > 1.15);
          // Letters as bright as what is behind them, such as teal on grey, are there but cannot be read.
          const hidden = list.slice(1).filter((item) => contrast(item.colour, ground) <= 1.15 && Math.hypot(item.colour[0] - ground[0], item.colour[1] - ground[1], item.colour[2] - ground[2]) > 45).reduce((sum, item) => sum + item.n, 0);
          if (hidden >= total * 0.12 && marks.reduce((sum, item) => sum + item.n, 0) < total * 0.05) faint = read = true;
          // A gap between words has nothing to read.
          else if (marks.reduce((sum, item) => sum + item.n, 0) >= total * 0.05) {
            grounds.push(ground);
            read = true;
            // Letters are the colour that stands out most. Thin strokes are softened by the picture, so the bar is lower than for exact colours.
            faint = Math.max(...marks.filter((item) => item.n > Math.max(2, total * 0.004)).map((item) => contrast(item.colour, ground)), 1) < (line.size >= 18 ? 2 : 2.6);
          }
        }
        if (to === right) break;
      }
      if (faint || (!read && right - left >= stretch * 2)) { issues.push({ code: "contrast", blocking: true, message: `${quote(line.text)} is hard to read against what is behind it. Move the shape or change its colour.` }); break; }
      if (!crossed && line.size < 18 && grounds.some((colour) => contrast(colour, grounds[0]) > 1.4)) { crossed = true; issues.push({ code: "crossing", blocking: false, message: `The edge of a shape runs through the text ${quote(line.text)}. Move the artwork into empty space, or keep the whole text on one colour.` }); }
    }
    if (page.lines.some((line) => line.right * scale > width + 2 || line.y > page.height)) issues.push({ code: "clipped", blocking: true, message: `Text runs off the edge of page ${index + 1}.` });
  });
  return issues.slice(0, 4);
}

/** The text a thin line or bar runs through. */
function strikes(shape: Shape, page: PdfContents["pages"][number], width: number, height: number): string | null {
  if (!["line", "rect"].includes(shape.kind) || shape.rotate) return null;
  const upright = shape.h > shape.w;
  const [w, h] = shape.kind === "line" ? (upright ? [shape.thickness ?? 0.4, shape.h] : [shape.w, shape.thickness ?? 0.4]) : [shape.w, shape.h];
  if (Math.min(w, h) > 2) return null;
  const x = shape.from.endsWith("right") ? width - shape.x - w : shape.x;
  const y = shape.from.startsWith("bottom") ? height - shape.y - h : shape.y;
  const MM = 72 / 25.4;
  // Only the middle of the letters counts, so an underline or a highlight along the foot of a word is left alone.
  return page.lines.find((line) => x < line.right / MM - 0.8 && x + w > line.x / MM + 0.8 && y < (line.y - line.size * 0.08) / MM && y + h > (line.y - line.size * 0.6) / MM)?.text ?? null;
}

/** The text a coloured ring is drawn behind. A pale one in the tint colour is quiet enough to sit under words. */
function throughRing(shape: Shape, page: PdfContents["pages"][number], width: number, height: number): string | null {
  if (shape.kind !== "ring" || ["tint", "white", "background"].includes(shape.colour)) return null;
  const MM = 72 / 25.4;
  const [rx, ry, band] = [shape.w / 2, shape.h / 2, shape.thickness ?? 1];
  const cx = (shape.from.endsWith("right") ? width - shape.x - shape.w : shape.x) + rx;
  const cy = (shape.from.startsWith("bottom") ? height - shape.y - shape.h : shape.y) + ry;
  const far = (x: number, y: number, a: number, b: number) => a > 0 && b > 0 ? Math.hypot((x - cx) / a, (y - cy) / b) : Infinity;
  return page.lines.find((line) => {
    const steps = Math.max(2, Math.ceil((line.right - line.x) / MM));
    return Array.from({ length: steps + 1 }, (_, i) => [(line.x + ((line.right - line.x) * i) / steps) / MM, (line.y - line.size * 0.3) / MM]).some(([x, y]) => far(x, y, rx, ry) < 1 && far(x, y, rx - band, ry - band) > 1);
  })?.text ?? null;
}

/** Stripes and dots under words make them hard to read, whatever the colours. The edges of each line of text are compared with the pattern's own area. */
export function checkPatterns(shapes: Shape[], pdf: PdfContents): CheckIssue[] {
  const MM = 72 / 25.4;
  for (const [index, page] of pdf.pages.entries()) {
    const [width, height] = [page.width / MM, page.height / MM];
    for (const shape of shapes) {
      const struck = (shape.on === "first" && index) || (shape.on === "later" && !index) ? null : strikes(shape, page, width, height);
      if (struck) return [{ code: "crossing", blocking: true, message: `A thin ${shape.kind === "rect" ? "bar" : "line"} runs straight through the text ${quote(struck)}. Take that shape out and use a rule block between the sections, or move it into empty space.` }];
      const ringed = (shape.on === "first" && index) || (shape.on === "later" && !index) ? null : throughRing(shape, page, width, height);
      if (ringed) return [{ code: "crossing", blocking: true, message: `The ring runs through the text ${quote(ringed)}. Move it into empty space, make it smaller, or leave it out.` }];
      if (!["stripes", "dots", "barcode"].includes(shape.kind) || (shape.on === "first" && index) || (shape.on === "later" && !index)) continue;
      const middle = [(shape.from.endsWith("right") ? width - shape.x - shape.w : shape.x) + shape.w / 2, (shape.from.startsWith("bottom") ? height - shape.y - shape.h : shape.y) + shape.h / 2];
      const turn = (-(shape.rotate ?? 0) * Math.PI) / 180;
      const inside = (x: number, y: number) => {
        const [a, b] = [x - middle[0], y - middle[1]];
        return Math.abs(a * Math.cos(turn) - b * Math.sin(turn)) < shape.w / 2 - 0.5 && Math.abs(a * Math.sin(turn) + b * Math.cos(turn)) < shape.h / 2 - 0.5;
      };
      const hit = page.lines.find((line) => [0, 0.25, 0.5, 0.75, 1].some((part) => inside((line.x + (line.right - line.x) * part) / MM, (line.y - line.size * 0.3) / MM)));
      if (hit) return [{ code: "crossing", blocking: true, message: `The ${shape.kind} run under the text ${quote(hit.text)}. Move them into empty space, such as a corner or the top margin, make them smaller, or leave them out.` }];
    }
  }
  return [];
}

/**
 * A hole is what a short column beside a tall one leaves behind when more text follows below both. It makes a page look unfinished. Space at the
 * end of the last row is not one, and neither is an empty coloured panel.
 */
export function checkHoles(measure: Measure, pdf: PdfContents, panel: boolean): CheckIssue[] {
  const span = (index: number) => { const lines = pdf.pages[index].lines.filter((line) => !/\bPage \d+$/.test(line.text)); return lines.length < 6 ? null : Math.max(...lines.map((line) => line.right)) - Math.min(...lines.map((line) => line.x)); };
  const [first, next] = [span(0), pdf.pages.length > 1 ? span(1) : null];
  const lopsided: CheckIssue[] = !panel && first && next && next < first * 0.7 ? [{ code: "hole", blocking: false, message: "On page 2 only one column has text and the other side is empty. Put the short sections in a row across the full width, above or below the career, so that the career uses the full width." }] : [];
  return [...lopsided, ...measure.holes.slice(0, 2).map(({ after, mm }) => ({
    code: "hole" as const, blocking: false as boolean,
    message: `There is an empty area ${Math.round(mm)} mm tall under ${quote(after)}, because the column beside it is longer. Put the section that comes next into that same column, or move the longer column into the last row.`,
  }))];
}

/** Share of the last page's height that holds text. `pinned`: a block held at the foot of the page is not where the text ends. */
export function lastPageFill(pdf: PdfContents, pinned = false): number {
  const page = pdf.pages[pdf.pages.length - 1];
  const heights = [...(page?.lines.map((line) => line.y) ?? [])].sort((a, b) => a - b);
  const gap = pinned ? heights.findIndex((y, i) => i > 0 && y - heights[i - 1] > page.height * 0.12 && y > page.height * 0.6) : -1;
  const lowest = heights[gap > 0 ? gap - 1 : heights.length - 1] ?? 0;
  return page ? Math.min(1, lowest / (page.height - 34)) : 0;
}

/** How many pages the text would take if none of them had an empty foot. */
export function pagesOfText(pdf: PdfContents): number {
  return pdf.pages.reduce((sum, _, i) => sum + lastPageFill({ ...pdf, pages: pdf.pages.slice(0, i + 1) }), 0);
}

export function checkPages(args: { expected: Expected[]; pdf: PdfContents; bytes: number; size: PageSize; maxPages: number | null }): CheckIssue[] {
  const { pdf } = args;
  const issues: CheckIssue[] = [];
  const fill = lastPageFill(pdf);
  if (args.maxPages && pdf.pageCount > args.maxPages) {
    const over = Math.max(0.05, (pdf.pageCount - args.maxPages - 1 + fill) / args.maxPages);
    issues.push({ code: "page_count", blocking: true, message: `It is ${pdf.pageCount} pages and must be ${args.maxPages}. It is over by about ${Math.round(over * 100)}%.`, over });
  }
  if (pdf.pageCount > LIMITS.pages) issues.push({ code: "page_count", blocking: true, message: `It is ${pdf.pageCount} pages. The most we can save is ${LIMITS.pages}.`, over: Math.max(0.05, (pdf.pageCount - LIMITS.pages - 1 + fill) / LIMITS.pages) });
  const [width, height] = PAGE_MM[args.size].map((mm) => (mm / 25.4) * 72);
  if (pdf.pages.some((page) => Math.abs(page.width - width) > 3 || Math.abs(page.height - height) > 3)) issues.push({ code: "page_size", blocking: true, message: `The pages are not ${args.size}.` });
  if (args.bytes > LIMITS.pdfBytes) issues.push({ code: "file_size", blocking: true, message: "The file is larger than 2.5 MB." });
  if (pdf.pages.some((page) => !page.text.trim())) issues.push({ code: "blank_page", blocking: true, message: "One page is blank." });
  else if (pdf.pageCount > 1 && fill < 0.14) issues.push({ code: "sparse_last_page", blocking: false, message: "The last page holds only a few lines." });
  const alone = new Set(args.expected.filter((item) => item.role === "fact").map((item) => squash(item.text)));
  const headings = new Set(args.expected.filter((item) => item.role === "heading" || item.role === "title").map((item) => squash(item.text)).filter((text) => !alone.has(text)));
  for (const page of pdf.pages.slice(0, -1)) {
    // Only the foot of a page can strand a heading. A job title printed under the name reads the same as the title of a job.
    for (const line of page.lines.filter((item) => item.y > page.height * 0.72 && headings.has(squash(item.text)))) {
      if (!page.lines.some((other) => other !== line && ((other.y > line.y + 2 && other.y < line.y + 80 && other.right > line.x) || (Math.abs(other.y - line.y) < 12 && other.x > line.right)))) issues.push({ code: "orphan_heading", blocking: true, message: `The heading ${quote(line.text)} is alone at the bottom of a page.` });
    }
  }
  return issues;
}

export function report(issues: CheckIssue[], pdf: PdfContents, bodySizePt: number): CheckReport {
  return { passed: !issues.some((issue) => issue.blocking), issues, pageCount: pdf.pageCount, bodySizePt, lastPageFill: Math.round(lastPageFill(pdf) * 100) / 100 };
}
