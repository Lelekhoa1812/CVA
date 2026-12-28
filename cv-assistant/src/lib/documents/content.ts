import { splitSentences } from "@/lib/text/sentences";
import { table } from "./table";
import { z } from "zod";
import type { Brief, ContentDoc, FactSnapshot, TextBlock } from "./types";
import { splitBullets, allSourceIds, chooseLanguages, languageList, sourceText, verbatimContent } from "./facts";
import { inventedNames, withoutPurpose } from "./grounding";
import { inventedQualifications } from "./known-names";
import { LIMITS } from "./types";

const line = z.string().trim().min(1).max(900);
/** A list where one entry in the wrong shape is dropped. Models often return good wording with one slip, and that must not cost all of it. */
const each = <T extends z.ZodType>(entry: T, max: number) => z.array(z.unknown()).transform((list) => list.flatMap((item) => { const read = entry.safeParse(item); return read.success ? [read.data as z.output<T>] : []; }).slice(0, max));
const short = (max: number) => z.string().transform((value) => value.slice(0, max));
const id = z.union([z.string(), z.object({ id: z.string() }).transform((item) => item.id)]);
const sources = z.union([each(z.string().max(12), 12), z.string().transform((value) => value.split(/[\s,]+/))]).catch([]).default([]);
const NOTE = "(?:[epdm]\\d{1,2}(?:\\.\\d{1,2})?|summary|skills|languages|sources?)";
const NOTES = new RegExp(`\\s*[(\\[]\\s*(?:sources?:\\s*)?${NOTE}(?:\\s*[,;&]\\s*(?:and\\s+)?${NOTE})*\\s*[)\\]]`, "gi");
/** Notes a model leaves for itself, "(e1)" or "as stated in my own words", are not part of the text. */
export const withoutNotes = (text: string): string => text.replace(NOTES, "").replace(/,? as (?:I )?(?:stated|noted|mentioned|said)(?: (?:in|by) (?:my (?:own words|self-assessment|profile|statement)|me|the (?:person|candidate|applicant)))(?=[.,;!?]|$)/gi, "");
const said = line.transform(withoutNotes);
const wording = z.object({ text: said, sources });
const bulletIn = z.union([wording, said.transform((text) => ({ text, sources: [] as string[] }))]);
const entries = (bullets: number, max: number) => each(z.object({ id: z.string(), bullets: each(bulletIn, bullets) }), max).optional().catch(undefined);

/** What the model may return: wording and choices. There is nowhere for it to put an employer, a title or a date. */
/** Some models put a whole letter in one paragraph with blank lines inside. */
const separate = (list: unknown): unknown => (!Array.isArray(list) ? list : list.flatMap((item) => {
  const text = typeof item === "string" ? item : (item as { text?: unknown } | null)?.text;
  if (typeof text !== "string" || !/\n\s*\n/.test(text)) return [item];
  return text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean).map((part) => (typeof item === "string" ? part : { ...(item as object), text: part }));
}));

/** Words in the body of a letter. */
export const bodyWords = (content: ContentDoc): number => (content.letter?.paragraphs ?? []).reduce((sum, item) => sum + item.text.split(/\s+/).filter(Boolean).length, 0);
/** Fewer than this is a note, not a letter. */
export const LEAST_WORDS = 50;

export const contentReply = z.object({
  headline: short(80).optional().catch(undefined),
  summary: z.union([bulletIn, z.null()]).optional().catch(undefined),
  experience: entries(12, LIMITS.jobs),
  projects: entries(8, LIMITS.projects),
  education: each(id, 10).optional().catch(undefined),
  skills: each(z.object({ label: short(40).catch("").default(""), items: each(z.string().max(LIMITS.skillChars), LIMITS.skills) }), 10).optional().catch(undefined),
  showLanguages: z.boolean().optional().catch(undefined),
  languages: each(z.string().max(60), 12).optional().catch(undefined),
  letter: z.object({ greeting: short(120).optional().catch(undefined), paragraphs: z.preprocess(separate, each(bulletIn, 12).refine((list) => list.length > 0)), closing: short(60).optional().catch(undefined) }).optional().catch(undefined),
  note: short(400).optional().catch(undefined),
}).refine((reply) => Boolean(reply.letter || reply.summary || reply.experience?.length || reply.projects?.length || reply.skills?.length || reply.summary === null || reply.headline || reply.education?.length || reply.languages || reply.showLanguages !== undefined), "No wording was returned");
export type ContentReply = z.infer<typeof contentReply>;

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
const tidy = (value: string) => value.replace(/\*\*|__|`/g, "").replace(/^\s*[-•*]\s+/, "").replace(/\s+/g, " ").trim();
const RANK_WORDS = /\b(expert|advanced|senior|certified|award|leading|best|years?)\b|\d/i;

/** A model sometimes says the same thing twice in one line: "Trained two staff, trained two staff." The second time is dropped. */
export function withoutEcho(text: string): string {
  const parts = text.split(/([,;.]\s+)/);
  const seen = new Set<string>();
  let out = "";
  for (let i = 0; i < parts.length; i += 2) {
    const key = parts[i].toLowerCase().replace(/^and\s+/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (key.split(" ").length >= 4 && seen.has(key)) continue;
    seen.add(key);
    out += (i && out ? parts[i - 1] : "") + parts[i];
  }
  return /[.!?]$/.test(text) && !/[.!?]$/.test(out) ? `${out}.` : out;
}

const PAST: Record<string, string> = table({ rebuild: "rebuilt", build: "built", lead: "led", run: "ran", write: "wrote", make: "made", win: "won", take: "took", grow: "grew", teach: "taught", sell: "sold", hold: "held", keep: "kept", bring: "brought", begin: "began", oversee: "oversaw", rewrite: "rewrote", redo: "redid", give: "gave", drive: "drove", speak: "spoke", find: "found", get: "got", meet: "met", "set": "set", cut: "cut" });
const contentWords = (text: string) => text.toLowerCase().match(/\p{L}{4,}/gu) ?? [];
/** Work the profile tells in the past stays in the past: "Rebuild the service" after "Rebuilt the service" would claim it is still going on. */
export function keepTense(source: string, text: string): string {
  const first = text.match(/^\p{L}+/u)?.[0];
  if (!first) return text;
  const verb = first.toLowerCase();
  const words = new Set(source.toLowerCase().match(/\p{L}+/gu) ?? []);
  if (words.has(verb)) return text;
  if ([`${verb}s`, `${verb}es`, `${verb.replace(/y$/, "ies")}`].some((form) => form !== verb && words.has(form))) return text;
  const forms = [PAST[verb], `${verb}ed`, `${verb}d`, `${verb.replace(/y$/, "i")}ed`, `${verb}${verb.at(-1)}ed`];
  const said = contentWords(text.slice(first.length));
  // Only a line about the same thing, that itself opens with the verb, says when it was done.
  const lines = source.toLowerCase().split(/\n+|(?<=[.!?;])\s+/).map((line) => line.replace(/^[^\p{L}]*(?:i )?/u, ""));
  const past = forms.find((form) => form && lines.some((line) => line.startsWith(`${form} `) && said.filter((item) => line.includes(item)).length * 2 >= said.length));
  return past ? `${past[0].toUpperCase()}${past.slice(1)}${text.slice(first.length)}` : text;
}

/** And work told in the present stays in the present: "Lead the rota and write the reviews" is not over yet. */
export function keepPresent(source: string, text: string): string {
  const said = contentWords(text);
  const line = source.split(/\n+|(?<=[.!?;])\s+/).map((item) => item.replace(/^[^\p{L}]*(?:I )?/u, "")).find((item) => said.filter((word) => item.toLowerCase().includes(word)).length * 2 >= said.length);
  if (!line) return text;
  const words = new Set(source.toLowerCase().match(/\p{L}+/gu) ?? []);
  let out = text;
  for (const [, start] of line.matchAll(/(?:^|\band )(\p{L}{3,})/gu)) {
    const verb = start.toLowerCase();
    for (const form of [PAST[verb], `${verb}ed`, `${verb}d`, `${verb.replace(/y$/, "i")}ed`, `${verb}${verb.at(-1)}ed`]) {
      if (!form || form === verb || words.has(form)) continue;
      out = out.replace(new RegExp(`(^|\\band )${form}\\b`, "iu"), (whole, before: string) => `${before}${/^\p{Lu}/u.test(whole.slice(before.length)) ? verb[0].toUpperCase() + verb.slice(1) : verb}`);
    }
  }
  return out;
}

/** A title under the name claims what someone is, so every word of it must come from their own titles, studies, skills or summary. */
export function supportedTitle(title: string, facts: FactSnapshot): boolean {
  if (title.split(/\s+/).length > 8) return false;
  const stems = (text: string) => (text.toLowerCase().match(/\p{L}{2,}/gu) ?? []).map((word) => word.slice(0, 6));
  // A course that has ended makes someone a graduate; the qualification itself is what proves it.
  const known = new Set([...stems([facts.summary, ...facts.experience.map((item) => item.role), ...facts.education.map((item) => item.qualification), ...facts.skills].join(" ")), "and", "of", "in"]);
  if (facts.education.some((item) => item.qualification)) known.add("gradua");
  // Rank comes from a job title only: "senior" in a summary may describe someone else.
  const ranks = title.toLowerCase().match(/\b(senior|lead|principal|head|chief|director|manager|registered|chartered|certified)\b/g) ?? [];
  const titles = [...facts.experience.map((item) => item.role), ...facts.education.map((item) => item.qualification)].join(" ").toLowerCase();
  return stems(title).every((word) => known.has(word)) && ranks.every((word) => titles.includes(word));
}

/** Turns the model's reply into content. Unknown ids and skills that are not in the profile are ignored, never added. */
/** Puts back jobs and projects a rewrite left out, in the person's own words and in their usual place. */
export const hasFewLines = (facts: FactSnapshot): boolean => { const all = verbatimContent("resume", facts); return [...all.experience, ...all.projects].reduce((sum, item) => sum + item.bullets.length, 0) <= 10; };

/** A source line is still on the page when the printed bullets already tell most of its words. */
export function lineTold(source: string, printed: string): boolean {
  const words = contentWords(source);
  const told = contentWords(printed).join(" ");
  return Boolean(words.length) && words.filter((word) => told.includes(word.slice(0, 5))).length * 2 >= words.length;
}

const itemName = (facts: FactSnapshot, factId: string) => facts.experience.find((item) => item.id === factId)?.company || facts.projects.find((item) => item.id === factId)?.name || "";

/** Source lines of jobs and projects still on the page that the printed bullets do not tell. Space cuts are already named. */
export function uncoveredLines(content: ContentDoc, facts: FactSnapshot): Array<{ what: string; reason: "relevance" }> {
  if (content.kind !== "resume") return [];
  const verbatim = verbatimContent("resume", facts);
  const cut = new Set((content.omitted ?? []).flatMap((item) => item.cut ? [item.cut.block.text, item.what] : []));
  return (["experience", "projects"] as const).flatMap((group) => content[group].flatMap((item) => {
    const own = verbatim[group].find((other) => other.factId === item.factId)?.bullets ?? [];
    const told = item.bullets.map((block) => block.text).join(" ");
    const name = itemName(facts, item.factId);
    return own.flatMap((block) => {
      if (item.bullets.some((kept) => kept.text === block.text) || lineTold(block.text, told) || cut.has(block.text) || cut.has(`${name}: ${block.text}`)) return [];
      return [{ what: `${name}: ${block.text}`, reason: "relevance" as const }];
    });
  }));
}

const educationName = (item: FactSnapshot["education"][number]) => [item.qualification, item.school].filter(Boolean).join(", ");
const printedSkills = (content: ContentDoc, facts: FactSnapshot) => new Set(content.skills.flatMap((group) => [...group.items, ...facts.skills.filter((item) => item.toLowerCase() === group.label.toLowerCase())]).map((item) => item.toLowerCase()));
const printedLanguages = (content: ContentDoc, facts: FactSnapshot) => {
  if (!content.showLanguages) return [] as string[];
  const kept = content.languages ? chooseLanguages(facts, content.languages) : undefined;
  return kept ?? languageList(facts);
};

/** Names source lines and profile parts a rewrite left out, so the version can list them. */
export function rememberMissingLines(content: ContentDoc, facts: FactSnapshot): ContentDoc {
  if (content.kind !== "resume") return content;
  const next = structuredClone(content);
  next.omitted = next.omitted ?? [];
  const skills = printedSkills(next, facts);
  const languages = new Set(printedLanguages(next, facts).map((item) => item.toLowerCase()));
  const education = new Set(next.education);
  const held = new Set([
    ...facts.skills.filter((item) => skills.has(item.toLowerCase())),
    ...facts.education.filter((item) => education.has(item.id)).map(educationName),
    ...languageList(facts).filter((item) => languages.has(item.toLowerCase())),
    ...(next.summary?.text ? ["your summary"] : []),
  ]);
  next.omitted = next.omitted.filter((item) => !held.has(item.what));
  const have = new Set(next.omitted.map((item) => item.what));
  const add = (what: string) => { if (what && !have.has(what)) { next.omitted.push({ what, reason: "relevance" }); have.add(what); } };
  for (const item of uncoveredLines(next, facts)) add(item.what);
  for (const skill of facts.skills) if (!skills.has(skill.toLowerCase())) add(skill);
  for (const item of facts.education) if (!education.has(item.id)) add(educationName(item));
  for (const language of languageList(facts)) if (!languages.has(language.toLowerCase())) add(language);
  if (facts.summary && !next.summary?.text) add("your summary");
  return next;
}

export function withEverything(content: ContentDoc, facts: FactSnapshot, groups: ReadonlyArray<"experience" | "projects"> = ["experience", "projects"]): ContentDoc {
  const next = structuredClone(content);
  const verbatim = verbatimContent(content.kind, facts);
  for (const group of groups) {
    // Someone with little to show needs every line. One already told in other words is not repeated.
    if (hasFewLines(facts)) for (const item of next[group]) {
      const own = verbatim[group].find((other) => other.factId === item.factId)?.bullets ?? [];
      // As many lines as the profile has: all told, perhaps in another language.
      if (item.bullets.length >= own.length) continue;
      const told = item.bullets.map((block) => block.text).join(" ");
      const ids = new Set(item.bullets.map((block) => block.id));
      for (const block of own) {
        if (item.bullets.some((kept) => kept.text === block.text) || lineTold(block.text, told)) continue;
        let id = block.id;
        for (let n = own.length + 1; ids.has(id); n += 1) id = `${item.factId}.${n}`;
        ids.add(id);
        item.bullets.push({ ...block, id });
      }
    }
    const missing = verbatim[group].filter((item) => !next[group].some((kept) => kept.factId === item.factId));
    if (!missing.length) continue;
    const place = (id: string) => facts[group].findIndex((item) => item.id === id);
    next[group] = [...next[group], ...missing].sort((a, b) => place(a.factId) - place(b.factId));
    const names = facts[group].filter((item) => missing.some((other) => other.factId === item.id)).map((item) => ("name" in item ? item.name : [item.role, item.company].filter(Boolean).join(", ")));
    next.omitted = next.omitted.filter((item) => item.cut || !names.includes(item.what));
  }
  return next;
}

/** A model may tell one piece of work twice in one job, in slightly different words. The first telling stays. */
export function withoutRepeats(blocks: TextBlock[]): TextBlock[] {
  const read = (text: string) => ({ words: new Set(contentWords(text).map((word) => word.slice(0, 6))), figures: (text.match(/\d[\d.,]*/g) ?? []).map((item) => item.replace(/[.,]+$/, "")).sort().join(" ") });
  const kept: Array<{ block: TextBlock } & ReturnType<typeof read>> = [];
  for (const block of blocks) {
    const now = read(block.text);
    const again = now.words.size >= 4 && kept.some((other) => {
      const shared = [...now.words].filter((word) => other.words.has(word)).length / Math.min(now.words.size, other.words.size);
      return other.figures === now.figures && shared >= (now.figures ? 0.7 : 0.85);
    });
    if (!again) kept.push({ block, ...now });
  }
  return kept.map((item) => item.block);
}

export function applyContentReply(base: ContentDoc, facts: FactSnapshot, reply: ContentReply): ContentDoc {
  const next: ContentDoc = structuredClone(base);
  const valid = new Set(allSourceIds(facts));
  const verbatim = verbatimContent(base.kind, facts);
  const make = (id: string, input: { text: string; sources: string[] }, owner: string | null): TextBlock => {
    const cited = input.sources.map((item) => item.trim()).filter((item) => valid.has(item));
    // A line under one job is proved by that job and by what the person said, never by another job or project.
    // Nor by the skills list or the summary: having a skill does not show it was used in that job.
    const own = owner && owner !== "summary" ? cited.filter((item) => !/^(?:[ep]\d|skills$|summary$)/.test(item)) : cited;
    const sourceIds = [...new Set(owner ? [owner, ...own] : own)];
    const given = owner && owner !== "summary" ? keepPresent(sourceText(facts, owner), keepTense(sourceText(facts, owner), withoutEcho(tidy(input.text)))) : withoutEcho(tidy(input.text));
    const text = base.kind === "resume" ? withoutPurpose((owner === "summary" ? allSourceIds(facts) : sourceIds).map((item) => sourceText(facts, item)).join("\n"), given) : given;
    const originals = [...verbatim.experience, ...verbatim.projects].find((item) => item.factId === owner)?.bullets ?? (owner === "summary" && verbatim.summary ? [verbatim.summary] : []);
    const same = originals.some((item) => norm(item.text) === norm(text));
    return { id, text, sourceIds, origin: same ? "verbatim" : sourceIds.some((item) => item.startsWith("m")) ? "stated" : "rewritten" };
  };
  if (reply.headline?.trim() && base.kind === "resume" && supportedTitle(tidy(reply.headline), facts)) next.headline = tidy(reply.headline);
  if (reply.summary === null) next.summary = null;
  else if (reply.summary && base.kind === "resume") {
    // A summary draws on the whole profile, so any fact may support it.
    const block = make("s", reply.summary, facts.summary ? "summary" : null);
    next.summary = { ...block, sourceIds: [...new Set([...block.sourceIds, ...allSourceIds(facts)])] };
  }
  const omitted = new Map(base.omitted.map((item) => [item.what, item]));
  const pick = (list: Array<{ id: string; bullets: Array<{ text: string; sources: string[] }> }> | undefined, group: "experience" | "projects") => {
    if (!list || base.kind !== "resume") return;
    const known = new Map(facts[group].map((item) => [item.id, "name" in item ? item.name : [item.role, item.company].filter(Boolean).join(", ")]));
    const seen = new Set<string>();
    const chosen = list.filter((item) => known.has(item.id) && !seen.has(item.id) && seen.add(item.id));
    if (!chosen.length && known.size) return;
    next[group] = chosen.map((item) => ({ factId: item.id, bullets: withoutRepeats(item.bullets.map((bullet, i) => make(`${item.id}.${i + 1}`, bullet, item.id))) }));
    for (const [id, name] of known) { if (seen.has(id)) omitted.delete(name); else omitted.set(name, { what: name, reason: "relevance" }); }
  };
  pick(reply.experience, "experience");
  pick(reply.projects, "projects");
  next.omitted = [...omitted.values()];
  if (reply.education && base.kind === "resume") { const ids = reply.education.filter((id) => facts.education.some((item) => item.id === id)); if (ids.length) next.education = ids; }
  if (reply.skills && base.kind === "resume") {
    const known = new Map(facts.skills.map((item) => [norm(item), item]));
    const used = new Set<string>();
    const groups = reply.skills.map((group) => ({
      label: RANK_WORDS.test(group.label) ? "" : tidy(group.label).replace(/:$/, ""),
      items: group.items.flatMap((item) => { const match = known.get(norm(item)); return match && !used.has(match) && used.add(match) ? [match] : []; }),
    })).filter((group) => group.items.length);
    // The name of a group is a claim too.
    const profile = allSourceIds(facts).map((id) => sourceText(facts, id)).join("\n");
    for (const group of groups) if (inventedNames(profile, group.label).length || inventedQualifications(profile, group.label).length) group.label = "";
    // One group needs no name of its own. If the name was one of the skills, it goes back in the list.
    if (groups.length === 1 && groups[0].label) { const own = known.get(norm(groups[0].label)); if (own && !used.has(own)) groups[0].items.unshift(own); groups[0].label = ""; }
    // Translated skills match nothing in the profile. The person's own list is better than the few that were left alone.
    const [asked, matched] = [reply.skills.reduce((sum, group) => sum + group.items.length, 0), groups.reduce((sum, group) => sum + group.items.length, 0)];
    if (groups.length && (asked - matched < 3 || (asked - matched) * 2 < matched)) next.skills = groups;
  }
  if (reply.showLanguages !== undefined && base.kind === "resume") next.showLanguages = reply.showLanguages && Boolean(facts.languages);
  if (reply.languages && base.kind === "resume" && facts.languages) {
    next.languages = chooseLanguages(facts, reply.languages);
    // Leaving one out is not leaving all of them out.
    if (reply.languages.length) next.showLanguages = true;
  }
  if (reply.letter && base.kind === "letter" && next.letter) {
    const seen = new Set<string>();
    // A sentence told once is not told again in a paragraph of its own.
    const all = reply.letter.paragraphs.map((item) => item.text.toLowerCase());
    next.letter.paragraphs = reply.letter.paragraphs.filter((item, i) => { const text = item.text.trim().toLowerCase(); const again = seen.has(text) || all.some((other, n) => n !== i && other.length > text.length && other.includes(text)); seen.add(text); return !again; })
      .map((item, i) => make(`l${i + 1}`, item, null)).filter((item) => !/^(dear|kind regards|yours|sincerely|regards)\b/i.test(item.text) || item.text.length > 60);
    const foreign = (text: string) => !/\d/.test(text) && text.trim().split(/\s+/).length <= 8 && !/\b(?:the|and|of|with|my)\b/i.test(next.letter!.paragraphs.map((item) => item.text).join(" "));
    if (reply.letter.greeting && (/^(dear|hello|hi|to)\b/i.test(reply.letter.greeting.trim()) || foreign(reply.letter.greeting))) next.letter.greeting = tidy(reply.letter.greeting).replace(/[\s:;,.]*$/, (end) => (/[:!]/.test(end) ? end.trim()[0] : ","));
    if (reply.letter.closing && (/^(kind|best|warm|yours|sincerely|regards|with|many thanks)/i.test(reply.letter.closing.trim()) || foreign(reply.letter.closing))) next.letter.closing = tidy(reply.letter.closing.split("\n")[0]).replace(/,?$/, ",");
  }
  return next;
}

export function letterDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" }).format(now);
}

// The profile writes its lines without "I". A line that opens with a verb can be told in the first person without changing a fact.
const DID = /^(?:[A-Z][a-z]+ed|Led|Ran|Built|Wrote|Won|Taught|Set|Cut|Made|Kept|Grew|Held|Sold|Oversaw|Began|Drove|Took|Gave|Brought|Spoke|Drew|Laid|Art directed|Self published|Lead|Run|Manage|Chair|Report|Teach|Write|Build|Design|Keep|Look after|Work)\b/;
const stem = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((word) => word.slice(0, 5)));

/** Paragraphs told by code from the person's own lines, the ones closest to the job first. Used when a model's letter is missing or too thin. */
export function factParagraphs(facts: FactSnapshot, jobText: string, already = "", most = 3): TextBlock[] {
  const wanted = stem(jobText);
  const said = stem(already);
  const near = (text: string) => [...stem(text)].filter((word) => wanted.has(word)).length;
  const fresh = (text: string) => { const own = [...stem(text)]; return own.length > 1 && own.filter((word) => said.has(word)).length / own.length < 0.45; };
  const entries = [
    ...facts.experience.map((item) => ({ id: item.id, lead: item.company ? `At ${item.company}, I` : "I", source: item.source })),
    ...facts.projects.map((item) => ({ id: item.id, lead: `For ${item.name}, I`, source: item.source })),
  ].map((item) => {
    const lines = splitBullets(item.source).flatMap((line) => splitSentences(line)).map((line) => line.trim().replace(/[.;,]+$/, "")).filter((line) => DID.test(line) && line.length < 260 && fresh(line));
    return { ...item, lines: lines.map((line, at) => ({ line, at, score: near(line) })).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, 3).sort((a, b) => a.at - b.at) };
  }).filter((item) => item.lines.length);
  const score = (item: (typeof entries)[number]) => Math.max(...item.lines.map((line) => line.score));
  return entries.map((item, at) => ({ item, at })).sort((a, b) => score(b.item) - score(a.item) || a.at - b.at).slice(0, most).map(({ item }, i) => ({
    id: `f${i + 1}`, sourceIds: [item.id], origin: "rewritten" as const,
    text: item.lines.map(({ line }, n) => `${n === 0 ? item.lead : n === 1 ? "I also" : "I"} ${line[0].toLowerCase()}${line.slice(1)}.`).join(" "),
  }));
}

/** The shell of a letter, with a plain body made only of the person's own facts. Used when no model can write one. */
export function plainLetter(facts: FactSnapshot, job: { jobTitle: string; company: string; jobText?: string }): ContentDoc {
  const base = verbatimContent("letter", facts);
  const role = facts.experience[0];
  const block = (id: string, text: string, sourceIds: string[]): TextBlock => ({ id, text, sourceIds, origin: "verbatim" });
  const opening = job.jobTitle ? `I am applying for the ${job.jobTitle} role${job.company ? ` at ${job.company}` : ""}.` : `I am writing to ask about work${job.company ? ` with ${job.company}` : ""}.`;
  const now = role ? ` My most recent role is ${role.role}${role.company ? ` at ${role.company}` : ""}.` : "";
  const told = factParagraphs(facts, `${job.jobTitle} ${job.jobText ?? ""}`);
  return {
    ...base,
    letter: {
      date: letterDate(), recipient: ["Hiring team", ...(job.company ? [job.company] : [])], greeting: "Dear hiring team,", closing: "Kind regards,",
      paragraphs: [
        block("l1", told.length ? opening : `${opening}${now}`, role ? [role.id] : []),
        ...(told.length ? told : facts.summary ? [block("l2", facts.summary, ["summary"])] : []),
        ...(facts.education[0]?.qualification ? [block("l4", `My study was the ${facts.education[0].qualification}${facts.education[0].school ? ` at ${facts.education[0].school}` : ""}.${facts.skills.length > 5 ? ` My skills include ${facts.skills.slice(0, 5).join(", ")} and ${facts.skills[5]}.` : ""}`, [facts.education[0].id, "skills"])] : []),
        block("l3", "I would welcome the chance to talk about the role. Thank you for reading my application.", []),
      ],
    },
  };
}

const blockSize = (block: TextBlock) => block.text.length + 40;

/**
 * Leaves out whole lines, oldest and least relevant first, until roughly `share` of the text is gone. The wording that stays is untouched.
 * Each cut is remembered so it can come back when there is room again.
 */
export function trimContent(content: ContentDoc, facts: FactSnapshot, share: number, jobText = ""): ContentDoc {
  const next = structuredClone(content);
  if (next.kind === "letter") return next;
  // Lines may already have been cut, so a place is counted in the whole list.
  const whole = restoreCuts(content);
  const placeOf = (factId: string, id: string) => [...whole.experience, ...whole.projects].find((item) => item.factId === factId)?.bullets.findIndex((block) => block.id === id) ?? 0;
  const words = new Set(jobText.toLowerCase().match(/[a-z][a-z+#.]{3,}/g) ?? []);
  const relevance = (text: string) => Math.min(3, (text.toLowerCase().match(/[a-z][a-z+#.]{3,}/g) ?? []).filter((word) => words.has(word)).length);
  const total = [...next.experience, ...next.projects].flatMap((item) => item.bullets).reduce((sum, block) => sum + blockSize(block), 0) + (next.summary?.text.length ?? 0) + (next.experience.length + next.projects.length) * 90 + 400;
  let toCut = total * share;
  const kept = askedToKeep(jobText);
  // A line the person asked to keep goes only after every line they did not mention.
  const held = (text: string) => (kept.some((word) => text.toLowerCase().includes(word)) ? 39.6 : 0);
  const candidates = [
    ...next.experience.flatMap((item, rank) => item.bullets.map((block, index) => ({ item, block, index, keep: index === 0 ? 40 - rank : rank === 0 && index < 3 ? 39.5 - index * 0.2 : rank === 1 && index === 1 ? 34.5 : 0, score: 20 - rank * 4 - index * 1.5 + relevance(block.text) * 2 }))),
    ...next.projects.flatMap((item, rank) => item.bullets.map((block, index) => ({ item, block, index, keep: index === 0 ? 20 - rank : 0, score: 12 - rank * 2 - index * 2 + relevance(block.text) * 2 }))),
  ].map((entry) => ({ ...entry, keep: Math.max(entry.keep, held(entry.block.text)) })).sort((a, b) => a.keep - b.keep || a.score - b.score);
  for (const { item, block, keep } of candidates) {
    // The first line of the most recent job is never cut.
    if (toCut <= 0 || keep === 40) break;
    item.bullets = item.bullets.filter((other) => other !== block);
    const name = facts.experience.find((fact) => fact.id === item.factId)?.company || facts.projects.find((fact) => fact.id === item.factId)?.name || "";
    next.omitted.push({ what: `${name}: ${block.text}`, reason: "space", cut: { factId: item.factId, index: placeOf(item.factId, block.id), block } });
    toCut -= blockSize(block);
  }
  return next;
}

/** The lists the person asked to have in full, as in "keep every publication". */
export function askedForAll(request: string): Array<"experience" | "projects"> {
  const groups = new Set<"experience" | "projects">();
  for (const sentence of request.split(/[.;!?\n]+/)) {
    if (/\b(?:remove|cut|drop|delete|hide|omit|leave out|without|not|don't|shorten)\b/i.test(sentence)) continue;
    for (const [, what] of sentence.matchAll(/\b(?:every|all(?: of)?(?: my| the)?)\s+(?:my\s+)?(publications?|papers?|grants?|projects?|jobs?|roles?|positions?)\b/gi)) groups.add(/^(?:job|role|position)/i.test(what) ? "experience" : "projects");
  }
  return [...groups];
}

/** Words the person asked to keep, as in "keep the board and safety wording". */
export function askedToKeep(request: string): string[] {
  const phrases = [...request.matchAll(/\bkeep (?:all )?(?:the |my |of the )?([^.;:\n]{3,60}?) (?:wording|words|lines?|bullets?|points?|details?|achievements?)\b/gi)];
  // "Keep my Antarctic supply role and both patents in full, word for word."
  const whole = [...request.matchAll(/\bkeep (?:the |my )?([^.;:\n]{3,80}?),? (?:in full|word for word|unchanged)\b/gi)];
  const common = ["same", "with", "about", "that", "this", "both", "role", "roles", "everything", "full", "word", "from"];
  return [...phrases, ...whole].flatMap((match) => match[1].toLowerCase().match(/[a-z][a-z+#]{3,}/g) ?? []).map((word) => word.replace(/(?<=[a-z]{3})s$/, "")).filter((word) => !common.includes(word));
}

/** Puts back the most useful of the lines cut to fit, when the page turned out to have room for them. */
export function putBack(content: ContentDoc, count: number): ContentDoc {
  const next = structuredClone(content);
  const jobs = [...next.experience, ...next.projects].map((item) => item.factId);
  const cuts = next.omitted.filter((item) => item.cut).sort((a, b) => jobs.indexOf(a.cut!.factId) - jobs.indexOf(b.cut!.factId) || a.cut!.index - b.cut!.index);
  // One for each job in turn, the latest first, so no job is left bare while another is full.
  const turns = cuts.map((item, i) => ({ item, turn: cuts.slice(0, i).filter((other) => other.cut!.factId === item.cut!.factId).length })).sort((a, b) => a.turn - b.turn).slice(0, count).map(({ item }) => item);
  return { ...restoreCuts({ ...next, omitted: turns }), omitted: next.omitted.filter((item) => !turns.includes(item)) };
}

/** Puts back everything that was left out only for lack of room. */
export function restoreCuts(content: ContentDoc): ContentDoc {
  const next = structuredClone(content);
  const cuts = next.omitted.filter((item) => item.cut).sort((a, b) => a.cut!.index - b.cut!.index);
  for (const { cut } of cuts) {
    const owner = [...next.experience, ...next.projects].find((item) => item.factId === cut!.factId);
    if (owner && !owner.bullets.some((block) => block.id === cut!.block.id)) owner.bullets.splice(Math.min(cut!.index, owner.bullets.length), 0, cut!.block);
  }
  next.omitted = next.omitted.filter((item) => !item.cut);
  return next;
}

export function applyContacts(content: ContentDoc, wants: Brief["wants"]): ContentDoc {
  if (!wants.hideContacts?.length && !wants.showContacts?.length) return content;
  const hidden = new Set([...content.hiddenContacts, ...(wants.hideContacts ?? [])]);
  for (const field of wants.showContacts ?? []) hidden.delete(field);
  return { ...content, hiddenContacts: [...hidden] };
}

/** Moves wording onto a newer copy of the profile. A line survives only when the text it came from has not changed. */
export function rebase(content: ContentDoc, before: FactSnapshot, after: FactSnapshot): ContentDoc {
  const fresh = verbatimContent(content.kind, after);
  if (content.kind === "letter") return { ...content, showHeadline: false };
  const key = (facts: FactSnapshot, id: string) => sourceText(facts, id);
  const carry = (group: "experience" | "projects") => fresh[group].flatMap((item) => {
    const oldId = before[group].find((fact) => key(before, fact.id) === key(after, item.factId))?.id;
    const old = content[group].find((entry) => entry.factId === oldId);
    // An unchanged job that had been left out stays out; a new or edited one comes in with the person's own words.
    if (oldId && !old) return [];
    return [old ? { factId: item.factId, bullets: old.bullets.map((block, i) => ({ ...block, id: `${item.factId}.${i + 1}`, sourceIds: block.sourceIds.map((id) => (id === oldId ? item.factId : id)) })) } : item];
  });
  return {
    ...fresh, experience: carry("experience"), projects: carry("projects"), summary: before.summary === after.summary ? content.summary : fresh.summary,
    skills: before.skills.join() === after.skills.join() ? content.skills : fresh.skills, hiddenContacts: content.hiddenContacts, showHeadline: content.showHeadline, omitted: content.omitted.filter((item) => !item.cut),
  };
}

/** Only sentences the person really wrote become facts. */
export function acceptStated(facts: FactSnapshot, message: string, quotes: string[]): FactSnapshot {
  const source = norm(message.slice(0, LIMITS.instructionChars));
  const accepted = quotes.map((quote) => quote.trim()).filter((quote) => quote.length > 3 && source.includes(norm(quote))).slice(0, 8);
  if (!accepted.length) return facts;
  const start = Math.max(0, ...facts.stated.map((item) => Number(item.id.slice(1)) || 0));
  return { ...facts, stated: [...facts.stated, ...accepted.map((text, i) => ({ id: `m${start + i + 1}`, text: text.slice(0, 1_500) }))].slice(-40) };
}

export const wordsIn = (content: ContentDoc) => [...content.experience, ...content.projects].flatMap((item) => item.bullets).reduce((sum, block) => sum + block.text.split(/\s+/).length, content.summary?.text.split(/\s+/).length ?? 0);
/** The year a job ended, or null while it goes on or cannot be read. */
const ended = (dates: string): number | null => (/present|current|now|today|ongoing/i.test(dates) ? null : Number(dates.match(/\b(?:19|20)\d{2}\b/g)?.pop()) || null);

/** Makes a resume shorter for good. What goes is not put back by the next change, unlike lines cut to fit a page. */
export function shortenFor(content: ContentDoc, before: ContentDoc, facts: FactSnapshot, shorter: NonNullable<Brief["shorter"]>, jobText: string, year = new Date().getFullYear()): ContentDoc {
  if (content.kind !== "resume") return content;
  const next = structuredClone(content);
  const jobOf = (id: string) => facts.experience.find((item) => item.id === id);
  const drop = (id: string) => { const job = jobOf(id); next.experience = next.experience.filter((item) => item.factId !== id); next.omitted.push({ what: [job?.role, job?.company].filter(Boolean).join(", "), reason: "asked" }); };
  if (shorter.years) for (const { factId } of [...next.experience]) { const end = ended(jobOf(factId)?.dates ?? ""); if (end && end < year - shorter.years && next.experience.length > 1) drop(factId); }
  if (shorter.oldest && next.experience.length > 1 && next.experience.length >= before.experience.length) drop([...next.experience].sort((a, b) => (ended(jobOf(a.factId)?.dates ?? "") ?? 9_999) - (ended(jobOf(b.factId)?.dates ?? "") ?? 9_999))[0].factId);
  const target = wordsIn(before) * (1 - (shorter.share ?? 0));
  if (!shorter.share || wordsIn(next) <= target * 1.05) return next;
  const had = new Set(next.omitted);
  const cut = trimContent(next, facts, Math.min(0.5, 1 - target / wordsIn(next)), jobText);
  return { ...cut, omitted: cut.omitted.filter((item) => !item.cut || had.has(item)) };
}
