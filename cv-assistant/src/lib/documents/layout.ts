import { table } from "./table";
import { parseColour } from "./colour";
import { headingLanguage } from "./heading-words";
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
export const BLOCKS = ["name", "headline", "monogram", "photo", "contact", ...SECTION_BLOCKS, "stats", ...LETTER_BLOCKS, "note", "rule", "space"] as const;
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
  /** For a note: a few words the person dictated, such as "Sheet 01". */
  text?: string;
  /** Signs drawn around the name, such as "> ". */
  before?: string; after?: string;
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
export type Row = Group & { fill?: string; fill2?: string; slant?: number; text?: string; height?: number; line?: "above" | "below"; dashed?: boolean; /** The last row, held at the foot of the page. */ foot?: boolean };
export const SHAPES = ["grid", "rect", "circle", "ring", "semicircle", "quarter", "triangle", "polygon", "wave", "line", "stripes", "dots", "frame", "barcode"] as const;
export type Shape = {
  kind: (typeof SHAPES)[number]; colour: string; colour2?: string; on: "first" | "all" | "later"; from: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  x: number; y: number; w: number; h: number; rotate?: number; radius?: number; thickness?: number; points?: Array<[number, number]>;
};
export type Headings = {
  mark: "none" | "rule-below" | "rule-above" | "rule-beside" | "bar" | "filled" | "dot" | "tab"; place: "above" | "left"; rail: number; caps: boolean; italic: boolean; align: Align; size: number; weight: 400 | 600 | 700; icons: boolean; colour?: string; font: "heading" | "body"; before?: string; after?: string; /** Language code for the names, and for a second line under each. */ language?: string; also?: string;
};
export type Footer = { show: "none" | "page" | "name-page"; align: Align };
export type Margins = { top: number; right: number; bottom: number; left: number };
export type QualityProfile = "designed" | "ats-plain" | "harvard-formal";
/** Floors that stay on the typed plan. Fit may tighten spacing, never these. */
export type Quality = { profile?: QualityProfile; minBodyPt?: number; marginFloorMm?: number; equalMargins?: boolean; reading?: "single" | "column-major" };
export type Layout = { margins: Margins; background?: string; /** A second colour for shapes and panels. */ second?: string; rows: Row[]; shapes: Shape[]; headings: Headings; footer: Footer; bullet: "disc" | "square" | "dash" | "none"; quality?: Quality };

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
  profile: "summary", about: "summary", "work-experience": "experience", work: "experience", jobs: "experience", employment: "experience", initials: "monogram", headshot: "photo", portrait: "photo", picture: "photo", contacts: "contact", "contact-details": "contact", title: "headline", role: "headline", strapline: "headline", tagline: "headline",
  language: "languages", project: "projects", numbers: "stats", metrics: "stats", "key-numbers": "stats", highlights: "stats", paragraphs: "body", letter: "body", "letter-body": "body", salutation: "greeting", signoff: "closing", "sign-off": "closing", divider: "rule", line: "rule", spacer: "space", gap: "space",
});
export const STYLES: Partial<Record<BlockType, readonly string[]>> = {
  contact: ["line", "stack", "labelled"], summary: ["plain", "lead"], experience: ["plain", "timeline", "cards", "ruled"], projects: ["plain", "timeline", "cards", "ruled"], education: ["plain", "timeline", "cards", "ruled"],
  skills: ["text", "groups", "list", "chips"], languages: ["line", "list", "chips"], stats: ["plain", "ruled", "cards"], body: ["plain", "dropcap"], signature: ["plain", "script"], headline: ["plain"],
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
  const sizes: Partial<Record<BlockType, [number, number]>> = { name: [14, 130], headline: [8.5, 30], monogram: [8, 110], photo: [14, 80], summary: [1, 1.7], signature: [10, 34], stats: [14, 44], space: [1, 60], rule: [0.25, 6], contact: [8.5, 12], note: [8, 40] };
  const range = sizes[type];
  return clean({
    type, style, dates: pick(raw.dates, ["right", "left", "under", "margin"] as const, { below: "under", "right-margin": "margin", "margin-right": "margin", "left-column": "left", gutter: "left" }), columns: num(raw.columns, 1, 3) as 1 | 2 | 3 | undefined, icons: yes(raw.icons), size: range ? num(raw.size, ...range) : undefined, fit: type === "name" ? yes(raw.fit) : undefined,
    weight: weight(raw.weight), italic: yes(raw.italic), caps: yes(raw.caps), align: align(raw.align), colour: colour(raw.colour ?? raw.color), font: typeof raw.font === "string" ? findFont(raw.font)?.id : undefined, heading: yes(raw.heading), box: readBox(raw.box ?? (raw.fill ? raw : undefined)),
    shape: pick(raw.shape, ["square", "circle", "none"] as const), line: pick(raw.line, ["solid", "dashed", "dotted", "double"] as const), before: ["name", "headline"].includes(type) ? signs(raw.before) : undefined, after: ["name", "headline"].includes(type) ? signs(raw.after) : undefined, text: type === "note" && typeof raw.text === "string" ? raw.text.replace(/\s+/g, " ").trim().slice(0, 80) || undefined : undefined,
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
  const kind = pick(raw.kind ?? raw.type ?? raw.shape, SHAPES, { square: "rect", rectangle: "rect", bar: "rect", band: "rect", block: "rect", "half-circle": "semicircle", "quarter-circle": "quarter", border: "frame", "graph-paper": "grid", gridlines: "grid", "grid-lines": "grid" });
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
      ...readGroup({ ...row, columns: [] }, 1, budget, drop), columns: columns.length ? columns : [{ blocks: [] }], fill: colour(row.fill ?? row.background), fill2: colour(row.fill2 ?? row.gradient), slant: num(row.slant, 0, 60), text: colour(row.text), height: num(row.height, 4, 200), line: pick(row.line, ["above", "below"] as const), dashed: yes(row.dashed), foot: yes(row.foot),
    });
  });
  if (!rows.some((row) => row.columns.some((column) => column.blocks.length))) return { layout: null, dropped };
  const h = obj(raw.headings);
  const m = obj(raw.margins);
  const q = obj(raw.quality);
  const d = DEFAULT_HEADINGS;
  const footer = typeof raw.footer === "string" ? { show: raw.footer } : obj(raw.footer);
  const quality = clean({
    profile: pick(q.profile, ["designed", "ats-plain", "harvard-formal"] as const, { ats: "ats-plain", harvard: "harvard-formal", designed: "designed" }),
    minBodyPt: num(q.minBodyPt ?? q.minBody, 9.5, 12),
    marginFloorMm: num(q.marginFloorMm ?? q.marginFloor, 10, 25),
    equalMargins: yes(q.equalMargins),
    reading: pick(q.reading, ["single", "column-major"] as const, { "one-column": "single", columns: "column-major" }),
  });
  return {
    dropped,
    layout: clean({
      margins: { top: num(m.top, 10, 40) ?? 17, right: num(m.right, 12, 80) ?? 19, bottom: num(m.bottom, 10, 40) ?? 16, left: num(m.left, 12, 80) ?? 19 }, background: colour(raw.background), second: colour(raw.second), rows, shapes: list(raw.shapes).slice(0, 24).flatMap((item) => readShape(item, drop) ?? []),
      ...(Object.keys(quality).length ? { quality } : {}),
      headings: clean({
        mark: pick(h.mark ?? h.style, ["none", "rule-below", "rule-above", "rule-beside", "bar", "filled", "dot", "tab"] as const, { plain: "none", underline: "rule-below", rule: "rule-below", "bar-left": "bar", boxed: "filled", dots: "dot", overline: "rule-above" }) ?? d.mark, place: pick(h.place, ["above", "left"] as const, { rail: "left", hanging: "left", side: "left" }) ?? d.place, rail: num(h.rail, 20, 60) ?? d.rail, caps: yes(h.caps) ?? d.caps,
        italic: yes(h.italic) ?? d.italic, align: align(h.align) ?? d.align, size: num(h.size, 0.9, 2.6) ?? d.size, weight: weight(h.weight) ?? d.weight, icons: yes(h.icons) ?? d.icons, colour: colour(h.colour ?? h.color), font: pick(h.font, ["heading", "body"] as const) ?? d.font, before: signs(h.before), after: signs(h.after), language: headingLanguage(h.language), also: headingLanguage(h.also),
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

/** Signs only: letters and digits would be words nobody checked. */
const signs = (value: unknown): string | undefined => (typeof value === "string" && /^[[\](){}<>/\\|#$%*+~=_:;.,·•–—»«›‹&@!\- ]{1,4}$/.test(value) && value.trim() ? value : undefined);

/** A side panel cut into one piece for each row leaves blank blocks of colour down the page. It becomes one column beside everything it runs past. */
function joinPanels(layout: Layout) {
  for (const right of [true, false]) {
    const side = (row: Row) => (row.columns.length > 1 ? row.columns[right ? row.columns.length - 1 : 0] : undefined);
    const has = layout.rows.map((row) => { const column = side(row); return column?.fill && !row.fill2 && !row.slant && (!row.fill || ["tint", "white", layout.background].includes(row.fill)) ? column : undefined; });
    const first = has.findIndex(Boolean);
    let last = first;
    while (last + 1 < has.length && has[last + 1]?.fill === has[first]?.fill) last += 1;
    if (first < 0 || last === first) continue;
    const rows = layout.rows.slice(first, last + 1);
    const panel: Column = { ...has[first]!, width: Math.max(...has.slice(first, last + 1).map((column) => column!.width ?? 60)), blocks: has.slice(first, last + 1).flatMap((column) => column!.blocks.filter((item) => isGroup(item) || item.type !== "space")) };
    const main: Column = { blocks: rows.flatMap((row): Array<Block | Group> => { const rest = row.columns.filter((column) => column !== side(row)); return rest.length === 1 ? rest[0].blocks : [{ columns: rest, ...(row.gap ? { gap: row.gap } : {}), ...(row.divider ? { divider: true } : {}) }]; }) };
    layout.rows.splice(first, rows.length, { ...(rows[0].gap ? { gap: rows[0].gap } : {}), columns: right ? [main, panel] : [panel, main] });
  }
}

/** Two lines meeting, one from the row and one from a block, look like a mistake. */
function tidyRules(layout: Layout) {
  const isRule = (item: Block | Group | undefined) => Boolean(item && !isGroup(item) && item.type === "rule");
  layout.rows.forEach((row, index) => {
    const before = layout.rows[index - 1];
    if (row.line === "above" && before && (before.line === "below" || before.columns.every((column) => isRule(column.blocks[column.blocks.length - 1])))) { delete row.line; delete row.dashed; }
    const lined = row.line === "above" || before?.line === "below";
    for (const column of row.columns) {
      const section = (item: Block | Group | undefined) => Boolean(item && !isGroup(item) && (SECTION_BLOCKS as readonly string[]).includes(item.type) && item.heading !== false);
      column.blocks = column.blocks.filter((item, at) => !(isRule(item) && ((lined && at === 0) || isRule(column.blocks[at - 1]) || (at === column.blocks.length - 1 && row.columns.length > 1) || (layout.headings.mark === "rule-above" && section(column.blocks[at + 1])))));
    }
  });
}

/** Lines of text a section takes in a column this wide, near enough to compare two columns. */
function roughLines(block: Block, content: ContentDoc, width: number): number {
  const each = Math.max(12, width / 1.75);
  const rows = (text: string) => Math.ceil(text.length / each);
  const entries = (list: ContentDoc["experience"]) => list.reduce((sum, item) => sum + 3 + item.bullets.reduce((all, bullet) => all + rows(bullet.text) + 0.2, 0), 2);
  switch (block.type) {
    case "summary": return content.summary ? rows(content.summary.text) + 2 : 0;
    case "experience": return entries(content.experience);
    case "projects": return entries(content.projects);
    case "education": return 2 + content.education.length * 3.4;
    case "skills": return 2 + content.skills.reduce((sum, group) => sum + (block.style === "list" ? group.items.length / (block.columns ?? 1) : rows(group.items.join(", ")) + 1), 0);
    case "languages": return 3;
    default: return 0;
  }
}

/** One plain column half empty beside a full one is evened out by moving a section across. Sections the person placed themselves stay. */
export function balanceColumns(input: Layout, content: ContentDoc, asked: string, textWidth: number): Layout {
  const layout = structuredClone(input);
  if (content.kind !== "resume") return layout;
  for (const row of layout.rows) {
    if (row.columns.length !== 2 || row.columns.some((column) => column.fill || column.blocks.some(isGroup))) continue;
    const room = textWidth - (row.gap ?? 8);
    const wide = row.columns.map((column, i) => column.width ?? room - (row.columns[1 - i].width ?? room / 2));
    const tall = () => row.columns.map((column, i) => column.blocks.reduce((sum, item) => sum + roughLines(item as Block, content, wide[i]), 0));
    for (let turn = 0; turn < 2; turn += 1) {
      const now = tall();
      const long = now[0] > now[1] ? 0 : 1;
      if (now[1 - long] > now[long] * 0.62 || now[long] < 14) break;
      const best = row.columns[long].blocks.filter((item): item is Block => !isGroup(item) && ["projects", "education", "skills", "languages"].includes(item.type) && !new RegExp(item.type.replace(/s$/, ""), "i").test(asked))
        .map((item) => ({ item, gap: Math.abs(now[long] - roughLines(item, content, wide[long]) - now[1 - long] - roughLines(item, content, wide[1 - long])) })).sort((a, b) => a.gap - b.gap)[0];
      if (!best || best.gap >= now[long] - now[1 - long] || row.columns[long].blocks.filter((item) => !["rule", "space"].includes((item as Block).type)).length < 2) break;
      row.columns[long].blocks = row.columns[long].blocks.filter((item) => item !== best.item);
      row.columns[1 - long].blocks.push(best.item);
    }
  }
  tidyRules(layout);
  return layout;
}

/** Makes a plan complete for this content: each needed block once, nothing this document cannot fill, letters in letter order. */
export function completeLayout(input: Layout, kind: DocumentKind, needed: BlockType[]): Layout {
  const layout = structuredClone(input);
  const foreign: readonly string[] = kind === "letter" ? [...SECTION_BLOCKS, "stats"] : LETTER_BLOCKS;
  const seen = new Set<string>();
  removeWhere(layout, (block) => {
    if (foreign.includes(block.type)) return true;
    if (block.type === "note") return !block.text;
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
  joinPanels(layout);
  tidyRules(layout);
  // Only a closing strip sits at the foot of the page. The letter itself, or the career, held there leaves a hole in the middle.
  const main = new Set(places(layout).filter((place) => ["body", "experience"].includes(place.block.type)).map((place) => place.row));
  layout.rows.forEach((row, index) => { if (row.foot && (index !== layout.rows.length - 1 || main.has(index))) delete row.foot; });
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
    if (column.fill && (column.width ?? 0) >= 30 && column.blocks.every((item) => !isGroup(item) && ["space", "rule"].includes(item.type))) return true;
    column.blocks = column.blocks.filter((item) => { if (!isGroup(item)) return full(item.type); item.columns = item.columns.filter((inner) => !clear(inner)); return item.columns.length > 0; });
    return before > 0 && column.blocks.every((item) => !isGroup(item) && ["space", "rule"].includes(item.type)) && before > column.blocks.length;
  };
  layout.rows = layout.rows.filter((row) => { row.columns = row.columns.filter((column) => !clear(column)); return row.columns.length > 0; });
  return layout;
}

/** An empty circle or frame drawn where a photo was asked for looks unfinished, so the person's initials take its place. */
export function fillPhoto(input: Layout, type: "monogram" | "photo" = "monogram"): Layout {
  const layout = structuredClone(input);
  const frames = layout.shapes.filter((shape) => ["circle", "ring", "frame", "rect"].includes(shape.kind) && shape.w >= 18 && shape.w <= 70 && Math.abs(shape.w - shape.h) < shape.w * 0.35);
  if (!frames.length || findBlock(layout, "monogram") || findBlock(layout, "photo")) return layout;
  const [frame] = frames;
  const spot = layout.rows[0]?.columns.find((column) => column.blocks.some((item) => !isGroup(item) && item.type === "space") && column.blocks.every((item) => !isGroup(item) && ["space", "rule"].includes(item.type)));
  if (!spot) return layout;
  layout.shapes = layout.shapes.filter((shape) => !frames.includes(shape));
  spot.blocks = [{ type, size: Math.min(40, Math.round(frame.w)), shape: ["circle", "ring"].includes(frame.kind) ? "circle" : "square" }];
  return layout;
}

/** Without a photo to print, or when nobody asked for one, its place goes to the initials or closes up. With one, the page always shows it. */
export function settlePhoto(input: Layout, wish: "show" | "keep" | "none", has: boolean): Layout {
  const layout = structuredClone(input);
  const spot = findBlock(layout, "photo");
  const drop = (found: NonNullable<ReturnType<typeof findBlock>>) => { found.parents[found.parents.length - 1].blocks.splice(found.index, 1); };
  if (wish === "none") { if (spot) drop(spot); return layout; }
  if (spot && !has) { if (findBlock(layout, "monogram")) drop(spot); else (spot.parents[spot.parents.length - 1].blocks[spot.index] as Block).type = "monogram"; return layout; }
  if (wish !== "show" || spot || !has) return layout;
  const initials = findBlock(layout, "monogram");
  if (initials) { const block = initials.parents[initials.parents.length - 1].blocks[initials.index] as Block; initials.parents[initials.parents.length - 1].blocks[initials.index] = { type: "photo", size: Math.max(28, Math.min(60, block.size ?? 34)), shape: block.shape === "square" ? "square" : "circle" }; return layout; }
  const panel = layout.rows.flatMap((row) => row.columns).find((column) => column.fill && (column.width ?? 999) <= 90 && column.blocks.length);
  if (panel) { panel.blocks.unshift({ type: "photo", size: 36, shape: "circle" }, { type: "space", size: 3 }); return layout; }
  const name = findBlock(layout, "name");
  // Beside the name, at the right, where it takes no height of its own.
  if (name && name.parents.length === 1) {
    const column = name.parents[0];
    const last = Math.max(name.index, ...column.blocks.map((item, i) => (!isGroup(item) && ["headline", "contact"].includes(item.type) ? i : -1)));
    const rest = column.blocks.splice(last + 1);
    const top = column.blocks.splice(0);
    column.blocks.push({ align: "center", gap: 6, columns: [{ blocks: top }, { width: 34, align: "right", blocks: [{ type: "photo", size: 32, shape: "circle" }] }] }, ...rest);
  } else (name?.parents[name.parents.length - 1] ?? layout.rows[0].columns[0]).blocks.unshift({ type: "photo", size: 32, shape: "circle" });
  return layout;
}

/** Sections in the order they read best without side columns: what stands beside the career history comes after it. */
export function careerOrder(design: { order: SectionId[]; sidebar: SectionId[]; layout?: Layout | null }): SectionId[] {
  const all = SECTION_IDS as readonly string[];
  const main = design.layout && findBlock(design.layout, "experience") ? mainColumn(design.layout, "resume") : null;
  const inside = (column: Column): string[] => column.blocks.flatMap((item) => (isGroup(item) ? item.columns.flatMap(inside) : all.includes(item.type) ? [item.type] : []));
  const rows = design.layout?.rows ?? [];
  const at = main ? rows.findIndex((row) => row.columns.some((column) => column === main || column.blocks.some((item) => isGroup(item) && item.columns.includes(main)))) : -1;
  // A row across the full width above the career, such as a profile, still comes first.
  const before = rows.slice(0, Math.max(0, at)).flatMap((row) => (row.columns.length === 1 ? row.columns.flatMap(inside) : []));
  const first = main ? [...before, ...inside(main)] : design.order.filter((id) => !design.sidebar.includes(id));
  return [...new Set(["summary", ...first, "experience", "projects", "education", "skills", "languages"])] as SectionId[];
}

export const QUALITY: Record<Exclude<QualityProfile, "designed">, Quality> = {
  "ats-plain": { profile: "ats-plain", minBodyPt: 9.5, marginFloorMm: 12.7, reading: "single" },
  "harvard-formal": { profile: "harvard-formal", minBodyPt: 9.5, marginFloorMm: 19.05, equalMargins: true, reading: "single" },
};

/** Puts the asked quality floors on a plan. Shapes go, because a formal or ATS page does not carry artwork. */
export function applyQuality(input: Layout, profile: QualityProfile, kind: DocumentKind, order: SectionId[]): Layout {
  const layout = structuredClone(input);
  if (profile === "designed") { delete layout.quality; return layout; }
  const base = QUALITY[profile];
  const quality = { ...base, ...layout.quality, profile, minBodyPt: Math.max(base.minBodyPt ?? 9.5, layout.quality?.minBodyPt ?? 0), marginFloorMm: Math.max(base.marginFloorMm ?? 0, layout.quality?.marginFloorMm ?? 0), ...(profile === "harvard-formal" ? { equalMargins: true, reading: "single" as const } : {}), ...(profile === "ats-plain" ? { reading: "single" as const } : {}) };
  layout.quality = quality;
  const floor = quality.marginFloorMm ?? 0;
  const raised = { top: Math.max(layout.margins.top, floor), right: Math.max(layout.margins.right, floor), bottom: Math.max(layout.margins.bottom, floor), left: Math.max(layout.margins.left, floor) };
  layout.margins = quality.equalMargins ? { top: Math.max(...Object.values(raised)), right: Math.max(...Object.values(raised)), bottom: Math.max(...Object.values(raised)), left: Math.max(...Object.values(raised)) } : raised;
  layout.shapes = [];
  return quality.reading === "single" && hasSideColumns(layout) ? singleColumn(layout, kind, order) : layout;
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
  const lead: Record<string, number> = { monogram: 0, photo: 0, name: 1, headline: 2, contact: 3 };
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
  const words = (column: Column): boolean => column.blocks.some((item) => (isGroup(item) ? item.columns.some(words) : !["rule", "space", "monogram", "photo", "name", "headline", "contact"].includes(item.type)));
  return layout.rows.some((row) => row.columns.filter(words).length > 1);
}
