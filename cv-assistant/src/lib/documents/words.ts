import type { ContentDoc, FactSnapshot, TextBlock } from "./types";
import { headlineOf } from "./bind";
import type { PdfContents } from "./pdf-read";

// Motivation vs Logic:
// Motivation: fixing one word should not need a model, a wait of minutes, or the risk of other words changing.
// Logic: every line that is wording gets an id that says where it sits in the version. A change puts the person's exact text there. Names,
// employers, job titles and dates are facts from the profile, so they are not offered here.

export type EditablePart = { id: string; group: string; text: string; max: number; long: boolean };
export type WordEdit = { id: string; text: string };

const tidy = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();

export function editableParts(content: ContentDoc, facts: FactSnapshot): EditablePart[] {
  const parts: EditablePart[] = [];
  const add = (id: string, group: string, text: string, max: number, long = false) => parts.push({ id, group, text, max, long });
  if (content.letter) {
    add("greeting", "Greeting", content.letter.greeting, 160);
    content.letter.paragraphs.forEach((block, i) => add(`letter.${i}`, `Paragraph ${i + 1}`, block.text, 2_000, true));
    add("closing", "Closing", content.letter.closing, 80);
    return parts;
  }
  const headline = headlineOf(content, facts);
  if (headline) add("headline", "Title under your name", headline, 160);
  if (content.summary) add("summary", "Profile", content.summary.text, 1_500, true);
  for (const [key, list, name] of [
    ["experience", content.experience, (id: string) => { const fact = facts.experience.find((item) => item.id === id); return [fact?.role, fact?.company].filter(Boolean).join(", "); }],
    ["projects", content.projects, (id: string) => facts.projects.find((item) => item.id === id)?.name ?? ""],
  ] as const) list.forEach((entry, i) => entry.bullets.forEach((block, j) => add(`${key}.${i}.${j}`, name(entry.factId), block.text, 600, true)));
  content.skills.forEach((group, i) => { if (group.items.length) add(`skills.${i}`, group.label || "Skills", group.items.join(", "), 1_200, true); });
  return parts;
}

/** Whether an edit names a line this version does not have, for example one that was removed earlier. */
export function namesAMissingLine(content: ContentDoc, facts: FactSnapshot, edits: WordEdit[]) {
  const ids = new Set(editableParts(content, facts).map((part) => part.id));
  return edits.some((edit) => !ids.has(edit.id));
}

/** Puts the person's own words in. An emptied line goes; a line break makes two lines. Returns null when nothing differs. */
export function applyEdits(input: ContentDoc, facts: FactSnapshot, edits: WordEdit[]): { content: ContentDoc; facts: FactSnapshot; changed: number } | null {
  const was = new Map(editableParts(input, facts).map((part) => [part.id, part]));
  const wanted = new Map(edits.filter((edit) => was.has(edit.id) && tidy(edit.text) !== tidy(was.get(edit.id)!.text)).map((edit) => [edit.id, tidy(edit.text).slice(0, was.get(edit.id)!.max)]));
  if (!wanted.size) return null;
  const content = structuredClone(input);
  const stated = [...facts.stated];
  let next = Math.max(0, ...stated.map((item) => Number(item.id.slice(1)) || 0));
  // What they typed becomes something they told us, so a later check does not take it out again.
  const said = (text: string) => { next += 1; stated.push({ id: `m${next}`, text: text.slice(0, 1_500) }); return `m${next}`; };
  const rewrite = (block: TextBlock, id: string): TextBlock[] => {
    const text = wanted.get(id);
    if (text === undefined) return [block];
    return text.split("\n").filter(Boolean).map((line, i) => ({ id: i ? `${block.id}-${i + 1}` : block.id, text: line, sourceIds: [...block.sourceIds.filter((item) => !item.startsWith("m")), said(line)], origin: "stated" as const }));
  };
  if (content.letter) {
    content.letter.greeting = wanted.get("greeting") || content.letter.greeting;
    content.letter.closing = wanted.get("closing") || content.letter.closing;
    content.letter.paragraphs = content.letter.paragraphs.flatMap((block, i) => rewrite(block, `letter.${i}`));
  }
  const headline = wanted.get("headline");
  if (headline !== undefined) { if (headline) { content.headline = headline.replace(/\n/g, " "); said(headline); } else content.showHeadline = false; }
  if (content.summary && wanted.has("summary")) { const text = wanted.get("summary")!.replace(/\n/g, " "); content.summary = text ? rewrite(content.summary, "summary").slice(0, 1).map((block) => ({ ...block, text }))[0] : null; }
  for (const key of ["experience", "projects"] as const) content[key] = content[key].map((entry, i) => ({ ...entry, bullets: entry.bullets.flatMap((block, j) => rewrite(block, `${key}.${i}.${j}`)) }));
  content.skills = content.skills.map((group, i) => { const text = wanted.get(`skills.${i}`); return text === undefined ? group : { ...group, items: text.split(/[,\n]/).map((item) => item.trim()).filter(Boolean).slice(0, 40) }; });
  for (const [id, text] of wanted) if (id.startsWith("skills.") && text) said(text);
  return { content, facts: { ...facts, stated: stated.slice(-60) }, changed: wanted.size };
}

/** Where a line is printed, as shares of the page from 0 to 1. A line that runs over a page has a box on each. */
export type Spot = { page: number; left: number; top: number; width: number; height: number };
export type PlacedPart = EditablePart & { spots: Spot[] };
const letters = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Finds each line in the finished PDF, so it can be pressed on the page. One that cannot be found is still in the list beside it. */
export function placeParts(parts: EditablePart[], pdf: PdfContents): PlacedPart[] {
  const lines = pdf.pages.flatMap((page, index) => page.lines.map((line) => ({ line, index, page })));
  let text = "";
  const owner: number[] = [];
  lines.forEach(({ line }, i) => { const own = letters(line.text); text += own; for (let k = 0; k < own.length; k += 1) owner.push(i); });
  let from = 0;
  return parts.map((part) => {
    const wanted = letters(part.text);
    if (!wanted) return { ...part, spots: [] };
    // The same words may be printed twice, so the search goes on from the last line found before it starts again.
    let at = text.indexOf(wanted, from);
    if (at < 0) at = text.indexOf(wanted);
    if (at < 0) return { ...part, spots: [] };
    from = at + wanted.length;
    const spots = new Map<number, { l: number; t: number; r: number; b: number }>();
    for (const i of new Set(owner.slice(at, from))) {
      const { line, index } = lines[i];
      const box = spots.get(index) ?? { l: Infinity, t: Infinity, r: 0, b: 0 };
      spots.set(index, { l: Math.min(box.l, line.x), t: Math.min(box.t, line.y - line.size), r: Math.max(box.r, line.right), b: Math.max(box.b, line.y + line.size * 0.35) });
    }
    return { ...part, spots: [...spots].map(([index, box]) => { const { width, height } = pdf.pages[index]; return { page: index + 1, left: box.l / width, top: box.t / height, width: (box.r - box.l) / width, height: (box.b - box.t) / height }; }) };
  });
}
