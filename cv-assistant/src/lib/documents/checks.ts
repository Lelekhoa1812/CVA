import type { Expected } from "./bind";
import type { Measure } from "./browser";
import { contrast, type Rgb } from "./colour";
import { MAX_TRACKING_EM } from "./sanitise";
import type { PdfContents } from "./pdf-read";
import { LIMITS, type CheckIssue, type CheckReport } from "./types";
import { PAGE_MM } from "./bind";
import type { PageSize } from "./types";

// Motivation vs Logic:
// Motivation: published studies show vision models miss many layout faults, so a picture review cannot be the gate.
// Logic: everything that can be measured is measured from the finished PDF and the laid-out page. Only a page with no blocking issue is published.

export const MIN_BODY_PT = 9.5;
export const MIN_ANY_PT = 8;

const fold = (value: string) => value.normalize("NFKC").toLowerCase();
const squash = (value: string) => fold(value).replace(/[^\p{L}\p{N}]/gu, "");
const tokens = (value: string) => fold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const quote = (value: string) => `"${value.replace(/\s+/g, " ").slice(0, 70)}${value.length > 70 ? "..." : ""}"`;

export function checkText(expected: Expected[], pdf: PdfContents, columns: 1 | 2): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const raw = pdf.pages.map((page) => page.text).join("\n");
  const found = squash(raw);
  const wanted = expected.map((item) => squash(item.text)).filter(Boolean);
  if (found !== wanted.join("")) {
    const missing = expected.filter((item) => squash(item.text) && !found.includes(squash(item.text)));
    for (const item of missing.slice(0, 3)) issues.push({ code: "missing_text", blocking: true, message: `${quote(item.text)} cannot be read back from the PDF.` });
    if (!missing.length) {
      let at = 0;
      let ordered = true;
      for (const item of wanted) { const next = found.indexOf(item, at); if (next < 0) { ordered = false; break; } at = next + item.length; }
      if (!ordered) issues.push({ code: "reading_order", blocking: columns === 1, message: "Software reads the text in a different order from the page." });
    }
    const extra = found.length - wanted.join("").length;
    if (extra > 0) issues.push({ code: "added_text", blocking: true, message: `The PDF contains ${extra} letters or digits that are not in your content.` });
  }
  // Letters spread apart, or two words run together, pass the comparison above but not a reader looking for whole words.
  const words = new Set(tokens(raw));
  const broken = [...new Set(expected.filter((item) => item.role !== "contact").flatMap((item) => tokens(item.text)))].filter((item) => item.length > 2 && !words.has(item));
  if (broken.length) issues.push({ code: "missing_text", blocking: broken.length > 2 || expected.some((item) => ["name", "title"].includes(item.role) && tokens(item.text).some((part) => broken.includes(part))), message: `These words are broken up when software reads the PDF: ${broken.slice(0, 5).join(", ")}.` });
  return issues;
}

export function checkLayout(measure: Measure): { issues: CheckIssue[]; bodySizePt: number } {
  const issues: CheckIssue[] = [];
  for (const text of measure.overflow.slice(0, 3)) issues.push({ code: "overflow", blocking: true, message: `${quote(text)} runs past the edge of its space.` });
  const visible = measure.leaves.filter((leaf) => leaf.text.trim());
  for (const leaf of visible.filter((item) => item.hidden).slice(0, 3)) issues.push({ code: "hidden_text", blocking: true, message: `${quote(leaf.text)} is hidden.` });
  const body = visible.filter((leaf) => leaf.role === "wording");
  const bodySizePt = Math.round(Math.min(...(body.length ? body : visible).map((leaf) => leaf.size)) * 100) / 100;
  if (body.length && bodySizePt < MIN_BODY_PT - 0.05) issues.push({ code: "small_body", blocking: true, message: `Body text is ${bodySizePt} pt. The minimum is ${MIN_BODY_PT} pt.` });
  const small = visible.filter((leaf) => leaf.size < MIN_ANY_PT - 0.05).sort((a, b) => a.size - b.size)[0];
  if (small) issues.push({ code: "small_text", blocking: true, message: `${quote(small.text)} is ${small.size.toFixed(1)} pt. The minimum is ${MIN_ANY_PT} pt.` });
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

/** Share of the last page's height that holds text. */
export function lastPageFill(pdf: PdfContents): number {
  const page = pdf.pages[pdf.pages.length - 1];
  const lowest = Math.max(0, ...(page?.lines.map((line) => line.y) ?? []));
  return page ? Math.min(1, lowest / (page.height - 34)) : 0;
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
  const headings = new Set(args.expected.filter((item) => item.role === "heading" || item.role === "title").map((item) => squash(item.text)));
  for (const page of pdf.pages.slice(0, -1)) {
    for (const line of page.lines.filter((item) => headings.has(squash(item.text)))) {
      if (!page.lines.some((other) => other !== line && ((other.y > line.y + 2 && other.y < line.y + 80 && other.right > line.x) || (Math.abs(other.y - line.y) < 12 && other.x > line.right)))) issues.push({ code: "orphan_heading", blocking: true, message: `The heading ${quote(line.text)} is alone at the bottom of a page.` });
    }
  }
  return issues;
}

export function report(issues: CheckIssue[], pdf: PdfContents, bodySizePt: number): CheckReport {
  return { passed: !issues.some((issue) => issue.blocking), issues, pageCount: pdf.pageCount, bodySizePt, lastPageFill: Math.round(lastPageFill(pdf) * 100) / 100 };
}
