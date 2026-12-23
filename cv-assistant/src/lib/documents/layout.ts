import { table } from "./table";
import { parseColour } from "./colour";
import { findFont, type FontId } from "./font-catalog";
import { SECTION_IDS, type ContentDoc, type DocumentKind, type SectionId } from "./types";

// Motivation vs Logic:
// Motivation: restyling nine fixed pages delivered 18% of what people asked for, and pages written freely as HTML lost text, overlapped or ran
// over about half the time.
// Logic: a page is a plan. Rows hold columns, columns hold blocks, and shapes are drawn behind them. A model may arrange these in any way; tested
// code turns the plan into the page. Reading a plan never fails: what is not understood is dropped and named, and a block that was forgotten is
// put back, so no plan can lose a job.

export const SECTION_BLOCKS = SECTION_IDS;
export const LETTER_BLOCKS = ["date", "recipient", "greeting", "body", "closing", "signature"] as const;
export const BLOCKS = ["name", "headline", "monogram", "contact", ...SECTION_BLOCKS, "stats", ...LETTER_BLOCKS, "rule", "space"] as const;
export type BlockType = (typeof BLOCKS)[number];

export type Align = "left" | "center" | "right";
export type Box = { fill?: string; border?: string; radius?: number; pad?: number };
export type Block = {
  type: BlockType;
  /** The look of this block, from the list for its type. */
  style?: string;
  /** Where the dates of an entry go. */
  dates?: "right" | "left" | "under" | "margin";
  columns?: 1 | 2 | 3;
  icons?: boolean;
  /** Points for the name, headline and signature; millimetres for the monogram; em for the summary. */
  size?: number;
  /** The name fills its column on one line. */
  fit?: boolean;
  weight?: 400 | 600 | 700;
  italic?: boolean;
  caps?: boolean;
  align?: Align;
  colour?: string;
  font?: FontId;
  /** False leaves the section name off. */
  heading?: boolean;
  box?: Box;
  shape?: "square" | "circle" | "none";
  line?: "solid" | "dashed" | "dotted" | "double";
  items?: Array<{ value: string; label: string }>;
};
export type Group = { columns: Column[]; align?: "top" | "center" | "bottom"; divider?: boolean; gap?: number };
export type Column = {
  /** Millimetres. Columns without one share what is left. */
  width?: number;
  fill?: string;
  text?: string;
  headingColour?: string;
  align?: Align;
  blocks: Array<Block | Group>;
};
export type Row = Group & { fill?: string; fill2?: string; slant?: number; text?: string; height?: number; line?: "above" | "below"; dashed?: boolean };
export const SHAPES = ["rect", "circle", "ring", "semicircle", "quarter", "triangle", "polygon", "wave", "line", "stripes", "dots", "frame", "barcode"] as const;
export type Shape = {
  kind: (typeof SHAPES)[number]; colour: string; colour2?: string; on: "first" | "all" | "later"; from: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  x: number; y: number; w: number; h: number; rotate?: number; radius?: number; thickness?: number; points?: Array<[number, number]>;
};
export type Headings = {
  mark: "none" | "rule-below" | "rule-above" | "rule-beside" | "bar" | "filled" | "dot" | "tab"; place: "above" | "left"; rail: number; caps: boolean; italic: boolean; align: Align; size: number; weight: 400 | 600 | 700; icons: boolean; colour?: string; font: "heading" | "body";
};
export type Footer = { show: "none" | "page" | "name-page"; align: Align };
export type Margins = { top: number; right: number; bottom: number; left: number };
export type Layout = { margins: Margins; background?: string; /** A second colour for shapes and panels. */ second?: string; rows: Row[]; shapes: Shape[]; headings: Headings; footer: Footer; bullet: "disc" | "square" | "dash" | "none" };

export const DEFAULT_HEADINGS: Headings = { mark: "none", place: "above", rail: 34, caps: false, italic: false, align: "left", size: 1.2, weight: 700, icons: false, font: "heading" };
export const isGroup = (item: Block | Group): item is Group => "columns" in item && Array.isArray((item as Group).columns) && !("type" in item);

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const num = (value: unknown, low: number, high: number): number | undefined => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : NaN;
  return Number.isFinite(n) ? Math.round(Math.min(high, Math.max(low, n)) * 100) / 100 : undefined;
};
const word = (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase().replace(/[\s_]+/g, "-") : "");
const pick = <T extends string>(value: unknown, allowed: readonly T[], also: Record<string, T> = {}): T | undefined => {
  const text = word(value);
  return allowed.find((item) => item === text) ?? also[text];
};
const yes = (value: unknown): boolean | undefined => (typeof value === "boolean" ? value : value === "true" ? true : value === "false" ? false : undefined);
const weight = (value: unknown): 400 | 600 | 700 | undefined => { const n = value === "bold" ? 700 : value === "normal" || value === "regular" ? 400 : num(value, 300, 900); return n === undefined ? undefined : n < 500 ? 400 : n < 650 ? 600 : 700; };
/** Colours a plan may name. The first group follows the document's own colours, so a later "make it green" changes them all. */
export const COLOUR_TOKENS = ["accent", "tint", "ink", "muted", "second", "white"] as const;
const colour = (value: unknown): string | undefined => {
  const text = word(value).replace(/-/g, " ");
  if (!text || text === "none" || text === "transparent") return undefined;
  if ((COLOUR_TOKENS as readonly string[]).includes(text)) return text;
  if (text === "paper") return "white";
  return parseColour(text) ?? parseColour(typeof value === "string" ? value : "") ?? undefined;
};
const align = (value: unknown) => pick<Align>(value, ["left", "center", "right"], { centre: "center", centred: "center", start: "left", end: "right" });
const clean = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

const TYPE_ALIASES: Record<string, BlockType> = table({
  profile: "summary", about: "summary", "work-experience": "experience", work: "experience", jobs: "experience", employment: "experience", initials: "monogram", contacts: "contact", "contact-details": "contact", title: "headline", role: "headline", strapline: "headline", tagline: "headline",
  language: "languages", project: "projects", numbers: "stats", metrics: "stats", "key-numbers": "stats", highlights: "stats", paragraphs: "body", letter: "body", "letter-body": "body", salutation: "greeting", signoff: "closing", "sign-off": "closing", divider: "rule", line: "rule", spacer: "space", gap: "space",
});
export const STYLES: Partial<Record<BlockType, readonly string[]>> = {
  contact: ["line", "stack", "labelled"], summary: ["plain", "lead"], experience: ["plain", "timeline", "cards", "ruled"], projects: ["plain", "timeline", "cards", "ruled"], education: ["plain", "timeline", "cards", "ruled"],
  skills: ["text", "groups", "list", "chips"], stats: ["plain", "ruled", "cards"], body: ["plain", "dropcap"], signature: ["plain", "script"], headline: ["plain"],
};
const STYLE_ALIASES: Record<string, string> = table({ tags: "chips", pills: "chips", badges: "chips", bars: "chips", "progress-bars": "chips", inline: "line", stacked: "stack", comma: "text", grouped: "groups", bullets: "list", "drop-cap": "dropcap", handwriting: "script", handwritten: "script", standfirst: "lead", large: "lead", card: "cards", labels: "labelled" });

function readBox(value: unknown): Box | undefined {
  const raw = obj(value);
  const box = clean({ fill: colour(raw.fill ?? raw.background), border: colour(raw.border), radius: num(raw.radius, 0, 12), pad: num(raw.pad ?? raw.padding, 0, 15) });
  return box.fill || box.border ? box : undefined;
}

function readBlock(value: unknown, drop: (what: string) => void): Block | null {
  const raw = typeof value === "string" ? { type: value } : obj(value);
  const name = word(raw.type ?? raw.block);
  const type = (BLOCKS as readonly string[]).includes(name) ? (name as BlockType) : TYPE_ALIASES[name];
  if (!type) { if (name) drop(`a block called "${name.slice(0, 30)}"`); return null; }
  const styles = STYLES[type];
  const asked = word(raw.style ?? raw.variant);
  const style = styles?.includes(asked) ? asked : styles?.includes(STYLE_ALIASES[asked]) ? STYLE_ALIASES[asked] : undefined;
  if (asked && !style && asked !== "plain" && styles) drop(`the "${asked.slice(0, 30)}" style for ${type}`);
  const sizes: Partial<Record<BlockType, [number, number]>> = { name: [14, 130], headline: [8.5, 30], monogram: [8, 110], summary: [1, 1.7], signature: [10, 34], stats: [14, 44], space: [1, 60], rule: [0.25, 6], contact: [8.5, 12] };
  const range = sizes[type];
  return clean({
    type, style, dates: pick(raw.dates, ["right", "left", "under", "margin"] as const, { below: "under", "right-margin": "margin", "margin-right": "margin", "left-column": "left", gutter: "left" }), columns: num(raw.columns, 1, 3) as 1 | 2 | 3 | undefined, icons: yes(raw.icons), size: range ? num(raw.size, ...range) : undefined, fit: type === "name" ? yes(raw.fit) : undefined,
    weight: weight(raw.weight), italic: yes(raw.italic), caps: yes(raw.caps), align: align(raw.align), colour: colour(raw.colour ?? raw.color), font: typeof raw.font === "string" ? findFont(raw.font)?.id : undefined, heading: yes(raw.heading), box: readBox(raw.box ?? (raw.fill ? raw : undefined)),
    shape: pick(raw.shape, ["square", "circle", "none"] as const), line: pick(raw.line, ["solid", "dashed", "dotted", "double"] as const),
    items: type === "stats" ? list(raw.items).slice(0, 4).map(obj).flatMap((item) => (typeof item.label === "string" && (typeof item.value === "string" || typeof item.value === "number") ? [{ value: String(item.value).trim().slice(0, 24), label: item.label.trim().slice(0, 80) }] : [])) : undefined,
  });
}

const MAX_NODES = 60;
function readColumns(value: unknown, depth: number, budget: { left: number }, drop: (what: string) => void): Column[] {
  return list(value).slice(0, 4).map((item): Column => {
    const raw = Array.isArray(item) ? { blocks: item } : obj(item);
    const blocks: Array<Block | Group> = [];
    for (const child of list(raw.blocks ?? raw.children ?? (raw.type ? [raw] : []))) {
      if (budget.left-- <= 0) break;
      const node = obj(child);
      if (Array.isArray(node.columns) && !node.type) { if (depth < 3) blocks.push(readGroup(node, depth + 1, budget, drop)); continue; }
      const block = readBlock(child, drop);
      if (block) blocks.push(block);
    }
    return clean({ width: num(raw.width, 8, 205), fill: colour(raw.fill ?? raw.background), text: colour(raw.text), headingColour: colour(raw.headingColour ?? raw.headingColor), align: align(raw.align), blocks });
  });
}
const readGroup = (raw: Raw, depth: number, budget: { left: number }, drop: (what: string) => void): Group => clean({
  columns: readColumns(raw.columns, depth, budget, drop), align: pick(raw.align, ["top", "center", "bottom"] as const, { middle: "center", centre: "center", end: "bottom", start: "top" }), divider: yes(raw.divider), gap: num(raw.gap, 2, 30),
});

function readShape(value: unknown, drop: (what: string) => void): Shape | null {
  const raw = obj(value);
  const kind = pick(raw.kind ?? raw.type ?? raw.shape, SHAPES, { square: "rect", rectangle: "rect", bar: "rect", band: "rect", block: "rect", "half-circle": "semicircle", "quarter-circle": "quarter", border: "frame", grid: "dots" });
  if (!kind) { if (Object.keys(raw).length) drop(`a "${word(raw.kind ?? raw.type).slice(0, 24)}" shape`); return null; }
  const w = num(raw.w ?? raw.width ?? raw.size ?? raw.d, 0.2, 260) ?? 20;
  const points = kind === "polygon" ? list(raw.points).slice(0, 12).flatMap((item): Array<[number, number]> => { const [x, y] = list(item); const a = num(x, -60, 270); const b = num(y, -60, 350); return a === undefined || b === undefined ? [] : [[a, b]]; }) : undefined;
  if (kind === "polygon" && (points?.length ?? 0) < 3) return null;
  return clean({
    kind, colour: colour(raw.colour ?? raw.color ?? raw.fill) ?? "accent", colour2: colour(raw.colour2 ?? raw.color2), on: pick(raw.on ?? raw.pages, ["first", "all", "later"] as const, { every: "all", "all-pages": "all" }) ?? "first",
    from: pick(raw.from ?? raw.anchor, ["top-left", "top-right", "bottom-left", "bottom-right"] as const) ?? "top-left", x: num(raw.x, -100, 260) ?? 0, y: num(raw.y, -100, 340) ?? 0, w, h: num(raw.h ?? raw.height, 0.2, 340) ?? w, rotate: num(raw.rotate, -180, 180), radius: num(raw.radius, 0, 40), thickness: num(raw.thickness, 0.1, 12), points,
  });
}

/** Reads a plan written by a model. `dropped` names what was not understood, for the next attempt and for the reply. */
export function readLayout(value: unknown): { layout: Layout | null; dropped: string[] } {
  const dropped: string[] = [];
  const drop = (what: string) => { if (dropped.length < 12) dropped.push(what); };
  const raw = obj(value);
  const budget = { left: MAX_NODES };
  const rows = list(raw.rows).slice(0, 12).map((item): Row => {
    const row = obj(item);
    const columns = readColumns(row.columns ?? (row.blocks ? [{ blocks: row.blocks, align: row.textAlign }] : []), 1, budget, drop);
    return clean({
      ...readGroup({ ...row, columns: [] }, 1, budget, drop), columns: columns.length ? columns : [{ blocks: [] }], fill: colour(row.fill ?? row.background), fill2: colour(row.fill2 ?? row.gradient), slant: num(row.slant, 0, 60), text: colour(row.text), height: num(row.height, 4, 200), line: pick(row.line, ["above", "below"] as const), dashed: yes(row.dashed),
    });
  });
  if (!rows.some((row) => row.columns.some((column) => column.blocks.length))) return { layout: null, dropped };
  const h = obj(raw.headings);
  const m = obj(raw.margins);
  const d = DEFAULT_HEADINGS;
  const footer = typeof raw.footer === "string" ? { show: raw.footer } : obj(raw.footer);
  return {
    dropped,
    layout: clean({
      margins: { top: num(m.top, 10, 40) ?? 17, right: num(m.right, 12, 80) ?? 19, bottom: num(m.bottom, 10, 40) ?? 16, left: num(m.left, 12, 80) ?? 19 }, background: colour(raw.background), second: colour(raw.second), rows, shapes: list(raw.shapes).slice(0, 24).flatMap((item) => readShape(item, drop) ?? []),
      headings: clean({
        mark: pick(h.mark ?? h.style, ["none", "rule-below", "rule-above", "rule-beside", "bar", "filled", "dot", "tab"] as const, { plain: "none", underline: "rule-below", rule: "rule-below", "bar-left": "bar", boxed: "filled", dots: "dot", overline: "rule-above" }) ?? d.mark, place: pick(h.place, ["above", "left"] as const, { rail: "left", hanging: "left", side: "left" }) ?? d.place, rail: num(h.rail, 20, 60) ?? d.rail, caps: yes(h.caps) ?? d.caps,
        italic: yes(h.italic) ?? d.italic, align: align(h.align) ?? d.align, size: num(h.size, 0.9, 2.6) ?? d.size, weight: weight(h.weight) ?? d.weight, icons: yes(h.icons) ?? d.icons, colour: colour(h.colour ?? h.color), font: pick(h.font, ["heading", "body"] as const) ?? d.font,
      }),
      footer: { show: pick(footer.show, ["none", "page", "name-page"] as const, { "page-number": "page", "name-and-page": "name-page", name: "name-page", true: "name-page" }) ?? "none", align: align(footer.align) ?? "right" }, bullet: pick(raw.bullet, ["disc", "square", "dash", "none"] as const) ?? "disc",
    }) as Layout,
  };
}

// ---------------------------------------------------------------- reading and changing a plan

export type Place = { block: Block; row: number; column: number; columns: number; parents: Column[]; index: number };
/** Every block with where it sits, in the order of the plan. */
export function places(layout: Layout): Place[] {
  const found: Place[] = [];
  layout.rows.forEach((row, r) => row.columns.forEach((column, c) => {
    const walk = (parent: Column, parents: Column[]) => parent.blocks.forEach((item, index) => {
      if (isGroup(item)) item.columns.forEach((inner) => walk(inner, [...parents, inner]));
      else found.push({ block: item, row: r, column: c, columns: row.columns.length, parents, index });
    });
    walk(column, [column]);
  }));
  return found;
}
export const findBlock = (layout: Layout, type: BlockType): Place | undefined => places(layout).find((place) => place.block.type === type);

function removeWhere(layout: Layout, test: (block: Block) => boolean) {
  const visit = (column: Column) => { column.blocks = column.blocks.filter((item) => (isGroup(item) ? (item.columns.forEach(visit), true) : !test(item))); };
  layout.rows.forEach((row) => row.columns.forEach(visit));
}

export function mainColumn(layout: Layout, kind: DocumentKind): Column {
  const anchor = findBlock(layout, kind === "letter" ? "body" : "experience") ?? findBlock(layout, "summary");
  if (anchor) return anchor.parents[anchor.parents.length - 1];
  const last = layout.rows[layout.rows.length - 1];
  return [...last.columns].sort((a, b) => (b.width ?? 999) - (a.width ?? 999))[0];
}

/** The blocks this document must print, with what it has to say. */
export function neededBlocks(content: ContentDoc, has: { headline: boolean; contact: boolean }): BlockType[] {
  if (content.kind === "letter") return ["name", ...(has.headline ? ["headline" as const] : []), ...(has.contact ? ["contact" as const] : []), "date", ...(content.letter?.recipient.length ? ["recipient" as const] : []), "greeting", "body", "closing", "signature"];
  const sections: Record<SectionId, boolean> = { summary: Boolean(content.summary?.text), experience: content.experience.length > 0, projects: content.projects.length > 0, education: content.education.length > 0, skills: content.skills.some((group) => group.items.length), languages: content.showLanguages };
  return ["name", ...(has.headline ? ["headline" as const] : []), ...(has.contact ? ["contact" as const] : []), ...SECTION_IDS.filter((id) => sections[id])];
}

/** Makes a plan complete for this content: each needed block once, nothing this document cannot fill, letters in letter order. */
export function completeLayout(input: Layout, kind: DocumentKind, needed: BlockType[]): Layout {
  const layout = structuredClone(input);
  const foreign: readonly string[] = kind === "letter" ? [...SECTION_BLOCKS, "stats"] : LETTER_BLOCKS;
  const seen = new Set<string>();
  removeWhere(layout, (block) => {
    if (foreign.includes(block.type)) return true;
    if (["rule", "space"].includes(block.type)) return false;
    if (seen.has(block.type)) return true;
    seen.add(block.type);
    return block.type === "stats" && !block.items?.length;
  });
  for (const type of needed) {
    if (seen.has(type)) continue;
    if (type === "name") {
      const first = layout.rows[0].columns.find((column) => column.blocks.length) ?? layout.rows[0].columns[0];
      first.blocks.unshift({ type });
    } else if (type === "headline" || type === "contact") {
      const name = findBlock(layout, type === "contact" && findBlock(layout, "headline") ? "headline" : "name")!;
      name.parents[name.parents.length - 1].blocks.splice(name.index + 1, 0, { type });
    } else if (kind === "letter") {
      const order = LETTER_BLOCKS as readonly string[];
      const after = [...order].slice(0, order.indexOf(type)).reverse().map((item) => findBlock(layout, item as BlockType)).find(Boolean);
      if (after) after.parents[after.parents.length - 1].blocks.splice(after.index + 1, 0, { type }); else mainColumn(layout, kind).blocks.push({ type });
    } else {
      // A forgotten profile opens the career, where people expect it. Other sections close the column.
      const career = type === "summary" ? findBlock(layout, "experience") : undefined;
      if (career) career.parents[career.parents.length - 1].blocks.splice(career.index, 0, { type }); else mainColumn(layout, kind).blocks.push({ type });
    }
    seen.add(type);
  }
  // The parts of a letter that share a column keep their order.
  if (kind === "letter") {
    const rank = (block: Block) => (LETTER_BLOCKS as readonly string[]).indexOf(block.type);
    const visit = (column: Column) => {
      column.blocks.forEach((item) => { if (isGroup(item)) item.columns.forEach(visit); });
      const parts = column.blocks.filter((item): item is Block => !isGroup(item) && rank(item) >= 0).sort((a, b) => rank(a) - rank(b));
      column.blocks = column.blocks.map((item) => (!isGroup(item) && rank(item) >= 0 ? parts.shift()! : item));
    };
    layout.rows.forEach((row) => row.columns.forEach(visit));
  }
  // An empty column stays only when a shape or a fill is meant to be seen in it.
  layout.rows = layout.rows.filter((row) => row.columns.some((column) => column.blocks.length) || row.fill || row.height || row.columns.some((column) => column.fill));
  if (!layout.shapes.length) for (const row of layout.rows) { const kept = row.columns.filter((column) => column.blocks.length || column.fill); if (kept.length) row.columns = kept; }
  return layout;
}

/** Puts sections that share a column in the order asked for, without moving any to another column. */
export function orderSections(input: Layout, order: SectionId[]): Layout {
  const layout = structuredClone(input);
  const rank = (item: Block | Group) => (isGroup(item) ? -1 : (order as string[]).indexOf(item.type));
  const visit = (column: Column) => {
    column.blocks.forEach((item) => { if (isGroup(item)) item.columns.forEach(visit); });
    const sorted = column.blocks.filter((item) => rank(item) >= 0).sort((a, b) => rank(a) - rank(b));
    column.blocks = column.blocks.map((item) => (rank(item) >= 0 ? sorted.shift()! : item));
  };
  layout.rows.forEach((row) => row.columns.forEach(visit));
  // Plain full-width rows are read one after another, so a section may have to change rows.
  const plain = layout.rows.filter((row) => row.columns.length === 1 && !row.fill && !row.columns[0].fill).map((row) => row.columns[0]);
  const all = plain.flatMap((column) => column.blocks.filter((item) => rank(item) >= 0)).sort((a, b) => rank(a) - rank(b));
  for (const column of plain) column.blocks = column.blocks.map((item) => (rank(item) >= 0 ? all.shift()! : item));
  // Side by side, the left one is read first. Plain columns that are now the wrong way round change places.
  for (const row of layout.rows) {
    const first = row.columns.map((column) => Math.min(...column.blocks.map((item) => { const at = rank(item); return at < 0 ? 99 : at; })));
    const main = row.columns.map((column) => column.blocks.some((item) => !isGroup(item) && ["experience", "projects"].includes(item.type)));
    if (row.columns.length === 2 && main.every(Boolean) && row.columns.every((column) => !column.fill) && first[0] > first[1]) row.columns.reverse();
  }
  return layout;
}

/** Sections with nothing in them leave, and so do the columns and rows they leave empty. */
export function withoutEmpty(input: Layout, full: (type: BlockType) => boolean): Layout {
  const layout = structuredClone(input);
  const clear = (column: Column): boolean => {
    const before = column.blocks.length;
    // A wide coloured panel with nothing in it looks like something is missing. A narrow one is a stripe.
    if (!before && column.fill && (column.width ?? 0) >= 30) return true;
    column.blocks = column.blocks.filter((item) => { if (!isGroup(item)) return full(item.type); item.columns = item.columns.filter((inner) => !clear(inner)); return item.columns.length > 0; });
    return before > 0 && column.blocks.every((item) => !isGroup(item) && ["space", "rule"].includes(item.type)) && before > column.blocks.length;
  };
  layout.rows = layout.rows.filter((row) => { row.columns = row.columns.filter((column) => !clear(column)); return row.columns.length > 0; });
  return layout;
}

/** An empty circle or frame drawn where a photo was asked for looks unfinished, so the person's initials take its place. */
export function fillPhoto(input: Layout): Layout {
  const layout = structuredClone(input);
  const frames = layout.shapes.filter((shape) => ["circle", "ring", "frame", "rect"].includes(shape.kind) && shape.w >= 18 && shape.w <= 70 && Math.abs(shape.w - shape.h) < shape.w * 0.35);
  if (!frames.length || findBlock(layout, "monogram")) return layout;
  const [frame] = frames;
  const spot = layout.rows[0]?.columns.find((column) => column.blocks.some((item) => !isGroup(item) && item.type === "space") && column.blocks.every((item) => !isGroup(item) && ["space", "rule"].includes(item.type)));
  if (!spot) return layout;
  layout.shapes = layout.shapes.filter((shape) => !frames.includes(shape));
  spot.blocks = [{ type: "monogram", size: Math.min(40, Math.round(frame.w)), shape: ["circle", "ring"].includes(frame.kind) ? "circle" : "square" }];
  return layout;
}

/** Everything in one column, for people applying online. Header rows keep their arrangement. */
export function singleColumn(input: Layout, kind: DocumentKind, order: SectionId[]): Layout {
  const layout = structuredClone(input);
  const sections: readonly string[] = kind === "letter" ? LETTER_BLOCKS : [...SECTION_BLOCKS, "stats"];
  const rows: Row[] = [];
  const flat: Block[] = [];
  const top: Block[] = [];
  const others = (column: Column) => column.blocks.every((item) => (isGroup(item) ? item.columns.every(others) : !sections.includes(item.type)));
  for (const row of layout.rows) {
    if (row.columns.every(others) && !flat.length) { rows.push(row); continue; }
    const visit = (column: Column) => column.blocks.forEach((item) => { if (isGroup(item)) item.columns.forEach(visit); else if (sections.includes(item.type)) flat.push(item); else if (!["rule", "space"].includes(item.type)) top.push(item); });
    row.columns.forEach(visit);
  }
  const rank = (block: Block) => (kind === "letter" ? (LETTER_BLOCKS as readonly string[]) : (order as string[])).indexOf(block.type);
  const lead: Record<string, number> = { monogram: 0, name: 1, headline: 2, contact: 3 };
  top.sort((a, b) => (lead[a.type] ?? 9) - (lead[b.type] ?? 9));
  layout.rows = [...(top.length ? [{ columns: [{ blocks: top }] }] : []), ...rows, { columns: [{ blocks: flat.sort((a, b) => rank(a) - rank(b)) }] }];
  return layout;
}

/** A one column resume with its short lists moved beside the career. */
export function twoColumns(input: Layout, order: SectionId[]): Layout {
  const layout = singleColumn(input, "resume", order);
  const row = layout.rows[layout.rows.length - 1];
  const short = row.columns[0].blocks.filter((item) => !isGroup(item) && ["skills", "education", "languages"].includes(item.type));
  if (short.length && short.length < row.columns[0].blocks.length) {
    row.columns = [{ blocks: row.columns[0].blocks.filter((item) => !short.includes(item)) }, { width: 54, blocks: short }];
    row.gap = 10;
  }
  return layout;
}

/** True when text sits side by side, which some application systems read in the wrong order. */
export function hasSideColumns(layout: Layout): boolean {
  const words = (column: Column): boolean => column.blocks.some((item) => (isGroup(item) ? item.columns.some(words) : !["rule", "space", "monogram", "name", "headline", "contact"].includes(item.type)));
  return layout.rows.some((row) => row.columns.filter(words).length > 1);
}
