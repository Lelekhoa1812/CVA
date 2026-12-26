import type { PdfContents } from "../src/lib/documents/pdf-read";

export type Flow = { id: string; anchors: string[] };
export type FlowResult = { id: string; status: "pass" | "reversed" | "indeterminate"; reason?: string };
type Hit = { page: number; start: number; end: number };
// Preserve punctuation and symbols: C, C++ and C# must not become the same anchor.
const normal = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

/** Experimental oracle for caller-declared flows, not a way to infer intended order from a PDF. */
export function flowOrder(pdf: PdfContents, flows: Flow[]): FlowResult[] {
  const pages = pdf.pages.map((page) => normal(page.text));
  const anchors = flows.flatMap((flow, group) => flow.anchors.map((text, order) => ({ group, order, text: normal(text), hits: [] as Hit[], overlap: false })));
  for (const anchor of anchors) {
    if (!anchor.text) continue;
    pages.forEach((page, number) => {
      let position = 0;
      while (position <= page.length - anchor.text.length) {
        const start = page.indexOf(anchor.text, position);
        if (start < 0) break;
        const end = start + anchor.text.length;
        if ((start === 0 || page[start - 1] === " ") && (end === page.length || page[end] === " ")) anchor.hits.push({ page: number, start, end });
        position = start + 1;
      }
    });
  }
  // A shared substring or duplicated expected item cannot identify two distinct occurrences.
  for (let i = 0; i < anchors.length; i += 1) for (let j = i + 1; j < anchors.length; j += 1) {
    if (anchors[i].hits.some((a) => anchors[j].hits.some((b) => a.page === b.page && a.start < b.end && b.start < a.end))) anchors[i].overlap = anchors[j].overlap = true;
  }
  return flows.map((flow, index) => {
    const group = anchors.filter((item) => item.group === index).sort((a, b) => a.order - b.order);
    const usable = group.filter((item) => item.hits.length === 1 && !item.overlap);
    for (let i = 1; i < usable.length; i += 1) {
      const previous = usable[i - 1].hits[0]; const next = usable[i].hits[0];
      if (next.page < previous.page || (next.page === previous.page && next.start < previous.start)) return { id: flow.id, status: "reversed" };
    }
    if (group.length < 2 || usable.length !== group.length) return { id: flow.id, status: "indeterminate", reason: "too few uniquely matched, non-overlapping anchors" };
    return { id: flow.id, status: "pass" };
  });
}
