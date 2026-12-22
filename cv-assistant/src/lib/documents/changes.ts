import { COLOUR_NAMES, parseColour } from "./colour";
import { FONTS, type FontId } from "./font-catalog";
import { nameSome, verbatimContent } from "./facts";
import { allBlocks } from "./grounding";
import { LABELS, getSeed } from "./templates";
import type { ContentDoc, Design, FactSnapshot } from "./types";

/** Names what the new wording leaves out that the last one had, or that the profile has when this is the first. Lines cut for space are counted elsewhere. */
export function leftOut(before: { content: ContentDoc; facts: FactSnapshot } | null, after: ContentDoc, facts: FactSnapshot): string[] {
  if (after.kind !== "resume") return [];
  const all = verbatimContent("resume", facts);
  const had = before?.content ?? all;
  const ids = (list: ContentDoc["experience"]) => list.map((item) => item.factId);
  // Compared by name, because ids change when the profile is brought up to date. Something gone from the profile itself is not reported.
  const missing = (from: string[], to: string[], known: string[]) => from.filter((item) => !to.includes(item) && known.includes(item));
  const jobNames = (source: FactSnapshot, content: ContentDoc) => source.experience.filter((item) => ids(content.experience).includes(item.id)).map((item) => [item.role, item.company].filter(Boolean).join(" at "));
  const projectNames = (source: FactSnapshot, content: ContentDoc) => source.projects.filter((item) => ids(content.projects).includes(item.id)).map((item) => item.name);
  const items = (content: ContentDoc) => content.skills.flatMap((group) => group.items);
  const jobs = missing(jobNames(before?.facts ?? facts, had), jobNames(facts, after), jobNames(facts, all));
  const projects = missing(projectNames(before?.facts ?? facts, had), projectNames(facts, after), projectNames(facts, all));
  const skills = missing(items(had), items(after), facts.skills);
  const some = (names: string[], one: string, many: string, most = 3) => (names.length ? [`${names.length === 1 ? one : `${names.length} ${many}`} (${nameSome(names, most)})`] : []);
  const parts = [
    ...some(jobs, "one job", "jobs"), ...some(projects, "one project", "projects"), ...some(skills, "one skill", "skills", 6), ...(had.education.length && !after.education.length ? ["your education"] : []),
    ...(had.showLanguages && !after.showLanguages ? ["your languages"] : []), ...(had.summary && !after.summary ? ["your summary"] : []),
  ];
  const notes = parts.length ? [`I left out ${nameSome(parts, 6)}. Tell me if you want any of it back.`] : [];
  if (!before) {
    // Lines cut for space are reported on their own.
    const lines = (content: ContentDoc) => [...content.experience, ...content.projects].filter((item) => ids(after.experience).concat(ids(after.projects)).includes(item.factId)).reduce((sum, item) => sum + item.bullets.length, 0);
    const [from, to] = [lines(all), lines(after) + after.omitted.filter((item) => item.cut).length];
    if (to < from) notes.push(`Your profile has ${from} lines for these jobs and projects, and I used ${to}. Tell me if one you need is missing.`);
  }
  return notes;
}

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
  if (JSON.stringify(before.content.skills) !== JSON.stringify(after.content.skills)) {
    const items = (content: ContentDoc) => content.skills.flatMap((group) => group.items);
    const same = items(before.content).length === items(after.content).length && items(before.content).every((item) => items(after.content).includes(item));
    list.push(same ? "Skills rearranged" : "Skills changed");
  }
  const hidden = after.content.hiddenContacts.filter((item) => !before.content.hiddenContacts.includes(item));
  const shown = before.content.hiddenContacts.filter((item) => !after.content.hiddenContacts.includes(item));
  const label = (item: string) => (item === "linkedin" ? "LinkedIn" : item);
  if (hidden.length) list.push(`${hidden.map(label).join(" and ")} hidden`.replace(/^./, (char) => char.toUpperCase()));
  if (shown.length) list.push(`${shown.map(label).join(" and ")} shown`.replace(/^./, (char) => char.toUpperCase()));
  if (before.pageCount && after.pageCount && before.pageCount !== after.pageCount) list.push(`Now ${after.pageCount === 1 ? "one page" : `${after.pageCount} pages`}`);
  return list;
}
