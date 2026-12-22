import { COLOUR_NAMES, parseColour } from "./colour";
import { FONTS, type FontId } from "./font-catalog";
import { allBlocks } from "./grounding";
import { LABELS, getSeed } from "./templates";
import type { ContentDoc, Design, FactSnapshot } from "./types";

type Side = { content: ContentDoc; design: Design; facts: FactSnapshot; maxPages?: number | null; pageCount?: number };

/** Says what is different between two versions, worked out by comparing them rather than by asking a model. */
export function describeChanges(before: Side | null, after: Side): string[] {
  if (!before) return [];
  const list: string[] = [];
  const [a, b] = [before.design, after.design];
  if (a.seed !== b.seed) list.push(`Design changed to ${getSeed(b.seed).name}`);
  if (a.params.accent !== b.params.accent) list.push(`Colour is now ${[...COLOUR_NAMES].reverse().find((name) => parseColour(name) === b.params.accent) ?? b.params.accent}`);
  const font = (id: string) => FONTS[id as FontId]?.family ?? id;
  if (a.params.bodyFont !== b.params.bodyFont) list.push(`Text is set in ${font(b.params.bodyFont)}`);
  if (a.params.headingFont !== b.params.headingFont && b.params.headingFont !== b.params.bodyFont) list.push(`Headings are set in ${font(b.params.headingFont)}`);
  if (a.columns !== b.columns) list.push(b.columns === 2 ? "Two columns" : "One column");
  if (a.page !== b.page) list.push(`${b.page} paper`);
  if (before.content.kind === "resume" && a.order.join() !== b.order.join()) list.push(`Section order: ${b.order.filter((id) => (id === "summary" ? after.content.summary : id === "languages" ? after.content.showLanguages : after.content[id].length)).map((id) => (b.labels[id] || LABELS[id]).toLowerCase()).join(", ")}`);
  if (JSON.stringify(a.labels) !== JSON.stringify(b.labels)) list.push("Section names changed");
  const tuned = (["size", "lineHeight", "gap", "marginX", "marginY"] as const).filter((key) => a.params[key] !== b.params[key]);
  if (tuned.length && a.seed === b.seed) list.push(tuned.includes("size") ? `Text size is ${b.params.size} pt` : "Spacing adjusted");
  const headings = (css: string) => css.replace(/\n?\.label\{color:var\(--accent-text\)\}$/, "");
  if (headings(a.css) !== headings(b.css) && a.seed === b.seed) list.push("Styling details changed");

  const [x, y] = [allBlocks(before.content), allBlocks(after.content)];
  const old = new Set(x.map((block) => block.text));
  const now = new Set(y.map((block) => block.text));
  const added = y.filter((block) => !old.has(block.text)).length;
  const removed = x.filter((block) => !now.has(block.text)).length;
  const changed = Math.min(added, removed);
  const count = (n: number) => (n === 1 ? "1 line" : `${n} lines`);
  if (changed) list.push(`${count(changed)} reworded`);
  if (added > changed) list.push(`${count(added - changed)} added`);
  if (removed > changed) list.push(`${count(removed - changed)} left out`);
  if (JSON.stringify(before.content.skills) !== JSON.stringify(after.content.skills)) list.push("Skills rearranged");
  const hidden = after.content.hiddenContacts.filter((item) => !before.content.hiddenContacts.includes(item));
  const shown = before.content.hiddenContacts.filter((item) => !after.content.hiddenContacts.includes(item));
  const label = (item: string) => (item === "linkedin" ? "LinkedIn" : item);
  if (hidden.length) list.push(`${hidden.map(label).join(" and ")} hidden`.replace(/^./, (char) => char.toUpperCase()));
  if (shown.length) list.push(`${shown.map(label).join(" and ")} shown`.replace(/^./, (char) => char.toUpperCase()));
  if (before.pageCount && after.pageCount && before.pageCount !== after.pageCount) list.push(`Now ${after.pageCount === 1 ? "one page" : `${after.pageCount} pages`}`);
  return list;
}
