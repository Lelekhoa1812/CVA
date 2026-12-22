import { z } from "zod";
import type { Brief, ContentDoc, FactSnapshot, TextBlock } from "./types";
import { allSourceIds, sourceText, verbatimContent } from "./facts";
import { withoutPurpose } from "./grounding";
import { LIMITS } from "./types";

const line = z.string().trim().min(1).max(900);
/** A list where one entry in the wrong shape is dropped. Models often return good wording with one slip, and that must not cost all of it. */
const each = <T extends z.ZodType>(entry: T, max: number) => z.array(z.unknown()).transform((list) => list.flatMap((item) => { const read = entry.safeParse(item); return read.success ? [read.data as z.output<T>] : []; }).slice(0, max));
const short = (max: number) => z.string().transform((value) => value.slice(0, max));
const id = z.union([z.string(), z.object({ id: z.string() }).transform((item) => item.id)]);
const sources = z.union([each(z.string().max(12), 12), z.string().transform((value) => value.split(/[\s,]+/))]).catch([]).default([]);
const wording = z.object({ text: line, sources });
const bulletIn = z.union([wording, line.transform((text) => ({ text, sources: [] as string[] }))]);
const entries = (bullets: number, max: number) => each(z.object({ id: z.string(), bullets: each(bulletIn, bullets) }), max).optional().catch(undefined);

/** What the model may return: wording and choices. There is nowhere for it to put an employer, a title or a date. */
export const contentReply = z.object({
  summary: z.union([bulletIn, z.null()]).optional().catch(undefined),
  experience: entries(12, LIMITS.jobs),
  projects: entries(8, LIMITS.projects),
  education: each(id, 10).optional().catch(undefined),
  skills: each(z.object({ label: short(40).catch("").default(""), items: each(z.string().max(LIMITS.skillChars), LIMITS.skills) }), 10).optional().catch(undefined),
  showLanguages: z.boolean().optional().catch(undefined),
  letter: z.object({ greeting: short(120).optional().catch(undefined), paragraphs: each(bulletIn, 8).refine((list) => list.length > 0), closing: short(60).optional().catch(undefined) }).optional().catch(undefined),
  note: short(400).optional().catch(undefined),
}).refine((reply) => Boolean(reply.letter || reply.summary || reply.experience?.length || reply.projects?.length || reply.skills?.length), "No wording was returned");
export type ContentReply = z.infer<typeof contentReply>;

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
const tidy = (value: string) => value.replace(/\*\*|__|`/g, "").replace(/^\s*[-•*]\s+/, "").replace(/\s+/g, " ").trim();
const RANK_WORDS = /\b(expert|advanced|senior|certified|award|leading|best|years?)\b|\d/i;

/** Turns the model's reply into content. Unknown ids and skills that are not in the profile are ignored, never added. */
export function applyContentReply(base: ContentDoc, facts: FactSnapshot, reply: ContentReply): ContentDoc {
  const next: ContentDoc = structuredClone(base);
  const valid = new Set(allSourceIds(facts));
  const verbatim = verbatimContent(base.kind, facts);
  const make = (id: string, input: { text: string; sources: string[] }, owner: string | null): TextBlock => {
    const cited = input.sources.map((item) => item.trim()).filter((item) => valid.has(item));
    const sourceIds = [...new Set(owner ? [owner, ...cited] : cited)];
    const given = tidy(input.text);
    const text = base.kind === "resume" ? withoutPurpose((owner === "summary" ? allSourceIds(facts) : sourceIds).map((item) => sourceText(facts, item)).join("\n"), given) : given;
    const originals = [...verbatim.experience, ...verbatim.projects].find((item) => item.factId === owner)?.bullets ?? (owner === "summary" && verbatim.summary ? [verbatim.summary] : []);
    const same = originals.some((item) => norm(item.text) === norm(text));
    return { id, text, sourceIds, origin: same ? "verbatim" : sourceIds.some((item) => item.startsWith("m")) ? "stated" : "rewritten" };
  };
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
    next[group] = chosen.map((item) => ({ factId: item.id, bullets: item.bullets.map((bullet, i) => make(`${item.id}.${i + 1}`, bullet, item.id)) }));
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
    if (groups.length) next.skills = groups;
  }
  if (reply.showLanguages !== undefined && base.kind === "resume") next.showLanguages = reply.showLanguages && Boolean(facts.languages);
  if (reply.letter && base.kind === "letter" && next.letter) {
    next.letter.paragraphs = reply.letter.paragraphs.map((item, i) => make(`l${i + 1}`, item, null)).filter((item) => !/^(dear|kind regards|yours|sincerely|regards)\b/i.test(item.text) || item.text.length > 60);
    if (reply.letter.greeting && /^(dear|hello|hi|to)\b/i.test(reply.letter.greeting.trim())) next.letter.greeting = tidy(reply.letter.greeting).replace(/,?$/, ",");
    if (reply.letter.closing && /^(kind|best|warm|yours|sincerely|regards|with|many thanks)/i.test(reply.letter.closing.trim())) next.letter.closing = tidy(reply.letter.closing.split("\n")[0]).replace(/,?$/, ",");
  }
  return next;
}

export function letterDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" }).format(now);
}

/** The shell of a letter, with a plain body made only of the person's own facts. Used when no model can write one. */
export function plainLetter(facts: FactSnapshot, job: { jobTitle: string; company: string }): ContentDoc {
  const base = verbatimContent("letter", facts);
  const role = facts.experience[0];
  const block = (id: string, text: string, sourceIds: string[]): TextBlock => ({ id, text, sourceIds, origin: "verbatim" });
  const opening = job.jobTitle ? `I am applying for the ${job.jobTitle} role${job.company ? ` at ${job.company}` : ""}.` : `I am writing to ask about work${job.company ? ` with ${job.company}` : ""}.`;
  const now = role ? ` My most recent role is ${role.role}${role.company ? ` at ${role.company}` : ""}.` : "";
  return {
    ...base,
    letter: {
      date: letterDate(), recipient: ["Hiring team", ...(job.company ? [job.company] : [])], greeting: "Dear hiring team,", closing: "Kind regards,",
      paragraphs: [
        block("l1", `${opening}${now}`, role ? [role.id] : []),
        ...(facts.summary ? [block("l2", facts.summary, ["summary"])] : []),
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
  const words = new Set(jobText.toLowerCase().match(/[a-z][a-z+#.]{3,}/g) ?? []);
  const relevance = (text: string) => Math.min(3, (text.toLowerCase().match(/[a-z][a-z+#.]{3,}/g) ?? []).filter((word) => words.has(word)).length);
  const total = [...next.experience, ...next.projects].flatMap((item) => item.bullets).reduce((sum, block) => sum + blockSize(block), 0) + (next.summary?.text.length ?? 0) + (next.experience.length + next.projects.length) * 90 + 400;
  let toCut = total * share;
  const candidates = [
    ...next.experience.flatMap((item, rank) => item.bullets.map((block, index) => ({ item, block, index, keep: index === 0 ? 40 - rank : 0, score: 20 - rank * 4 - index * 1.5 + relevance(block.text) * 2 }))),
    ...next.projects.flatMap((item, rank) => item.bullets.map((block, index) => ({ item, block, index, keep: index === 0 ? 20 - rank : 0, score: 12 - rank * 2 - index * 2 + relevance(block.text) * 2 }))),
  ].sort((a, b) => a.keep - b.keep || a.score - b.score);
  for (const { item, block, index, keep } of candidates) {
    // The first line of the most recent job is never cut.
    if (toCut <= 0 || keep === 40) break;
    item.bullets = item.bullets.filter((other) => other !== block);
    const name = facts.experience.find((fact) => fact.id === item.factId)?.company || facts.projects.find((fact) => fact.id === item.factId)?.name || "";
    next.omitted.push({ what: `${name}: ${block.text}`, reason: "space", cut: { factId: item.factId, index, block } });
    toCut -= blockSize(block);
  }
  return next;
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
