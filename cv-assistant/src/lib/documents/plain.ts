import type { Types } from "mongoose";
import { DocumentVersionModel } from "@/lib/models/DocumentVersion";
import type { ContentDoc, Design, DocumentKind, FactSnapshot } from "./types";
import { careerOrder, hasSideColumns, type Layout } from "./layout";
import { FONTS, type FontId } from "./font-catalog";
import { renderDesigned, type Rendered } from "./render";

// Motivation vs Logic:
// Motivation: many application systems read straight across a page, so side columns come out mixed and section names in a margin get lost.
// Logic: the same words are printed once more in one column, with section names on their own lines and no artwork. The design is untouched.

const SEEDS_OF_TWO = (design: Design) => !design.layout && design.columns === 2;
/** True when software that reads across the page could mix this design up. */
export const mixesUp = (design: Design): boolean => SEEDS_OF_TWO(design) || Boolean(design.layout && (hasSideColumns(design.layout) || design.layout.headings.place === "left"));

export function plainDesign(design: Design, kind: DocumentKind): Design {
  const order = careerOrder(design);
  const usable = (id: string, fallback: string) => (FONTS[id as FontId] && !FONTS[id as FontId].displayOnly ? id : fallback);
  const bodyFont = usable(design.params.bodyFont, "source-sans-3");
  const layout: Layout = {
    margins: { top: 17, right: 19, bottom: 16, left: 19 }, shapes: [], footer: { show: "none", align: "right" }, bullet: "disc",
    rows: [{ columns: [{ blocks: [{ type: "name", size: 24 }, { type: "headline" }, { type: "contact", style: "line" }] }] }, { columns: [{ blocks: kind === "letter" ? (["date", "recipient", "greeting", "body", "closing", "signature"] as const).map((type) => ({ type })) : order.map((type) => ({ type, ...(["experience", "education"].includes(type) ? { dates: "right" as const } : {}) })) }] }],
    headings: { mark: "rule-below", place: "above", rail: 34, caps: false, italic: false, align: "left", size: 1.2, weight: 700, icons: false, font: "heading" },
  };
  return { ...design, columns: 1, sidebar: [], css: "", html: "", minPages: undefined, params: { ...design.params, bodyFont, headingFont: usable(design.params.headingFont, bodyFont), ink: "#1a1a1a", muted: "#555555", size: Math.min(11, Math.max(10, design.params.size)), lineHeight: 1.35, gap: 1 }, layout };
}

export async function renderPlain(args: { kind: DocumentKind; design: Design; content: ContentDoc; facts: FactSnapshot; pageCount?: number; signal?: AbortSignal }): Promise<Rendered> {
  return renderDesigned({ design: plainDesign(args.design, args.kind), content: args.content, facts: args.facts, maxPages: null, usual: args.pageCount, signal: args.signal });
}

const bytes = (value: unknown): Buffer => (Buffer.isBuffer(value) ? value : Buffer.from((value as { buffer: Uint8Array }).buffer));
type Saved = { _id: Types.ObjectId; content: ContentDoc; design: Design; facts: FactSnapshot; engine?: string; pageCount?: number; pdf: unknown; plainPdf?: unknown };
/** The one-column copy of a version. It is made once and kept, because a version never changes. */
export async function plainCopy(version: Saved, print = renderPlain): Promise<Buffer> {
  if (version.engine === "basic" || !mixesUp(version.design)) return bytes(version.pdf);
  if (version.plainPdf) return bytes(version.plainPdf);
  const { pdf, checks } = await print({ kind: version.content.kind, design: version.design, content: version.content, facts: version.facts, pageCount: version.pageCount });
  const wrong = checks.issues.find((issue) => issue.blocking && issue.code !== "page_count");
  if (wrong) throw new Error(`The one-column copy failed its checks: ${wrong.code}`);
  await DocumentVersionModel.updateOne({ _id: version._id }, { $set: { plainPdf: pdf } });
  return pdf;
}
