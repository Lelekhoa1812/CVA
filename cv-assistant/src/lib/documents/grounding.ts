import type { ContentDoc, FactSnapshot, TextBlock } from "./types";
import { allSourceIds, sourceText, splitBullets } from "./facts";

// Motivation vs Logic:
// Motivation: a rewrite can add a figure, a tool or an employer that the person never claimed.
// Logic: every rewritten block names its sources. Code compares figures (including "five" and "5"), and names, with those sources only.
// This is exact for figures. For names it is a strong filter, not proof; the model claim check and the person's own reading come after it.

const NUMBER_WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, dozen: 12, hundred: 100, thousand: 1000, million: 1_000_000, billion: 1_000_000_000,
};
const SCALE: Record<string, number> = { k: 1_000, thousand: 1_000, m: 1_000_000, mn: 1_000_000, million: 1_000_000, b: 1_000_000_000, bn: 1_000_000_000, billion: 1_000_000_000 };

/** Words that claim a size without a digit. Each needs the same word, or a real figure, in the source. */
const VAGUE_FIGURES = /\b(doubled|tripled|quadrupled|halved|dozens|hundreds|thousands|millions|billions|half|twice|third|quarter)\b/gi;

function figures(text: string): Set<string> {
  const found = new Set<string>();
  const lower = text.toLowerCase().replace(/(\d)[,\u00a0\u202f](?=\d{3}\b)/g, "$1");
  // A digit inside a name (Next.js 15, H2, S3, C4, 3D) still counts: the source must contain it too.
  for (const match of lower.matchAll(/(\d+(?:\.\d+)?)\s?(%|percent\b|per cent\b|k\b|thousand\b|mn?\b|million\b|bn?\b|billion\b)?/g)) {
    const percent = match[2] === "%" || match[2]?.startsWith("per");
    const scale = match[2] && !percent ? SCALE[match[2]] ?? 1 : 1;
    found.add(`${Number(match[1]) * scale}${percent ? "%" : ""}`);
  }
  for (const match of lower.matchAll(/\b([a-z]+)(?:-([a-z]+))?\b/g)) {
    const first = NUMBER_WORDS[match[1]];
    if (first === undefined) continue;
    const second = match[2] ? NUMBER_WORDS[match[2]] : undefined;
    found.add(String(first >= 20 && first < 100 && second && second < 10 ? first + second : first));
    if (second && second < 10 && first >= 20) found.add(String(first + second));
  }
  return found;
}

export function inventedFigures(source: string, rewrite: string): string[] {
  const known = figures(source);
  // "35" may be written "35%" in the source and the other way round only when the source had the percent sign.
  const bare = new Set([...known].map((value) => value.replace("%", "")));
  const invented = [...figures(rewrite)].filter((value) => !known.has(value) && !(bare.has(value) && !value.endsWith("%")));
  const sourceLower = source.toLowerCase();
  for (const match of rewrite.matchAll(VAGUE_FIGURES)) if (!sourceLower.includes(match[1].toLowerCase())) invented.push(match[1].toLowerCase());
  return [...new Set(invented)];
}

const BENEFIT = /(?:,?\s+(?:in order )?to|,?\s+thereby|,)\s+(?:further |significantly |greatly |better )?((?:improv|streamlin|enhanc|ensur|optimi[sz]|boost|strengthen|maximi[sz]|foster|accelerat|elevat|facilitat)[a-z]*)\b/gi;

/** "Ran weekly reviews to improve reliability" claims a purpose. It counts only when the person's own text says so. */
export function inventedPurpose(source: string, rewrite: string): Array<{ clause: string; at: number }> {
  const known = source.toLowerCase();
  return [...rewrite.matchAll(BENEFIT)].filter((match) => !known.includes(match[1].toLowerCase().slice(0, 6))).map((match) => ({ clause: match[0].replace(/^[,\s]+/, ""), at: match.index }));
}

/** Cuts such a clause when it simply ends the sentence. A clause with a figure, or with more after it, is left for the check. */
export function withoutPurpose(source: string, rewrite: string): string {
  return rewrite.split(/(?<=[.!?])\s+/).map((sentence) => {
    const found = inventedPurpose(source, sentence)[0];
    if (!found || found.at < 12) return sentence;
    const tail = sentence.slice(found.at).replace(/^[,\s]+/, "");
    return /[,;:\d]/.test(tail) ? sentence : `${sentence.slice(0, found.at)}${/[.!?]$/.exec(sentence)?.[0] ?? ""}`;
  }).join(" ");
}

const COMMON_CAPITALS = new Set(["i", "a", "an", "the", "my", "at", "as", "in", "on", "with", "for", "and", "to", "of", "by", "from", "this", "that", "i'm", "i've", "i'd", "i'll", "dear", "kind", "regards", "yours", "sincerely", "hiring", "manager", "team", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
const word = (value: string) => value.toLowerCase().replace(/[’']s$/, "").replace(/[^\p{L}\p{N}+#]/gu, "");

/** Names, products, acronyms and tools in the rewrite that none of the allowed text contains. */
export function inventedNames(allowed: string, rewrite: string): string[] {
  const flat = allowed.toLowerCase();
  const known = new Set(flat.split(/[\s/(),;:|–—-]+/).map(word).filter(Boolean));
  const squashed = flat.replace(/[^\p{L}\p{N}+#]/gu, "");
  const bad = new Set<string>();
  for (const sentence of rewrite.split(/(?<=[.!?:])\s+/)) {
    const tokens = sentence.split(/[\s/(),;|–—]+/).filter(Boolean);
    tokens.forEach((token, index) => {
      const bare = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, "");
      if (!bare) return;
      const capital = /^\p{Lu}/u.test(bare);
      const inner = /\p{Ll}\p{Lu}|[.+#]\p{L}|\p{L}[+#]|\p{Lu}{2,}/u.test(bare);
      // The first word of a sentence is capitalised by grammar, so only an unusual shape (acronym, camel case) counts there.
      if (!inner && (!capital || index === 0)) return;
      const key = word(bare);
      if (key.length < 2 || COMMON_CAPITALS.has(key) || known.has(key) || squashed.includes(key)) return;
      if (bare.split("-").every((part) => { const k = word(part); return !k || known.has(k) || COMMON_CAPITALS.has(k) || /^\p{Ll}/u.test(part); })) return;
      // Plurals and simple endings of a known word.
      if (known.has(key.replace(/s$/, "")) || known.has(`${key}s`)) return;
      bad.add(bare);
    });
  }
  return [...bad];
}

export type BlockProblem = { blockId: string; text: string; problem: string };

/**
 * Checks one rewritten block. `context` is text whose names may be mentioned but which proves nothing about the person,
 * such as the job advertisement: naming the employer is fine, taking its figures is not.
 */
export function checkBlock(block: TextBlock, facts: FactSnapshot, context = ""): BlockProblem | null {
  if (block.origin === "verbatim") return null;
  const valid = new Set(allSourceIds(facts));
  const ids = block.sourceIds.filter((id) => valid.has(id));
  const fail = (problem: string) => ({ blockId: block.id, text: block.text, problem });
  if (!ids.length && context === "") return fail("It does not say which profile facts it is based on.");
  const source = ids.map((id) => sourceText(facts, id)).join("\n");
  const figuresFound = inventedFigures(source, block.text);
  if (figuresFound.length) return fail(`These figures are not in the facts it cites: ${figuresFound.join(", ")}.`);
  const purpose = context === "" ? inventedPurpose(source, block.text) : [];
  if (purpose.length) return fail(`The profile does not say this was done "${purpose[0].clause}...". Leave the purpose out.`);
  // Names may come from anywhere in the profile, because a letter sentence can mention a skill and a project together.
  const everywhere = [facts.name, ...allSourceIds(facts).map((id) => sourceText(facts, id)), context].join("\n");
  const names = inventedNames(everywhere, block.text);
  if (names.length) return fail(`These names are not in the profile: ${names.join(", ")}.`);
  return null;
}

export function allBlocks(content: ContentDoc): TextBlock[] {
  return [
    ...(content.summary ? [content.summary] : []), ...content.experience.flatMap((item) => item.bullets), ...content.projects.flatMap((item) => item.bullets), ...(content.letter?.paragraphs ?? []),
  ];
}

export function checkContent(content: ContentDoc, facts: FactSnapshot, context = ""): BlockProblem[] {
  return allBlocks(content).map((block) => checkBlock(block, facts, content.kind === "letter" ? context || " " : "")).filter((item): item is BlockProblem => Boolean(item));
}

/**
 * Removes wording that failed twice. A bullet goes back to the person's own words (or the previous approved wording); a letter
 * paragraph loses only the sentences that fail. Returns what changed so the person is told.
 */
export function repairContent(content: ContentDoc, facts: FactSnapshot, problems: BlockProblem[], context = "", previous?: ContentDoc | null): { content: ContentDoc; notes: string[] } {
  if (!problems.length) return { content, notes: [] };
  const bad = new Set(problems.map((item) => item.blockId));
  const old = new Map(previous ? allBlocks(previous).map((block) => [block.id, block]) : []);
  const oldPasses = (id: string) => { const block = old.get(id); return block && !checkBlock(block, facts, content.kind === "letter" ? context || " " : "") ? block : null; };
  const next: ContentDoc = structuredClone(content);
  let restored = 0;
  let trimmed = 0;
  if (next.summary && bad.has(next.summary.id)) {
    next.summary = oldPasses(next.summary.id) ?? (facts.summary ? { id: "s", text: facts.summary, sourceIds: ["summary"], origin: "verbatim" } : null);
    restored += 1;
  }
  for (const group of [next.experience, next.projects]) {
    for (const item of group) {
      if (!item.bullets.some((block) => bad.has(block.id))) continue;
      const originals = splitBullets(facts.experience.find((entry) => entry.id === item.factId)?.source ?? facts.projects.find((entry) => entry.id === item.factId)?.source ?? "");
      const used = new Set<string>();
      item.bullets = item.bullets.flatMap((block) => {
        if (!bad.has(block.id)) return [block];
        restored += 1;
        const before = oldPasses(block.id);
        if (before) return [before];
        const closest = originals.filter((text) => !used.has(text)).sort((a, b) => overlap(b, block.text) - overlap(a, block.text))[0];
        if (!closest) return [];
        used.add(closest);
        return [{ id: block.id, text: closest, sourceIds: [item.factId], origin: "verbatim" as const }];
      });
    }
  }
  if (next.letter) {
    next.letter.paragraphs = next.letter.paragraphs.flatMap((block) => {
      if (!bad.has(block.id)) return [block];
      const kept = block.text.split(/(?<=[.!?])\s+/).filter((sentence) => !checkBlock({ ...block, text: sentence }, facts, context || " "));
      trimmed += 1;
      return kept.length ? [{ ...block, text: kept.join(" ") }] : [];
    });
  }
  const notes: string[] = [];
  if (restored) notes.push(`${restored === 1 ? "One line" : `${restored} lines`} went back to your own wording because the rewrite added something your profile does not say.`);
  if (trimmed) notes.push("I removed sentences that said something your profile does not support.");
  return { content: next, notes };
}

function overlap(a: string, b: string): number {
  const words = new Set(a.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  return (b.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((item) => words.has(item)).length;
}
