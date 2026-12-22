import { inventedAuthority } from "@/lib/text/authority";
import { splitSentences } from "@/lib/text/sentences";
import type { ContentDoc, FactSnapshot, TextBlock } from "./types";
import { allSourceIds, sourceText, splitBullets } from "./facts";
import { inventedFigures } from "./figures";
import { COMMON_WORD_TOOLS, EVERYDAY_TOOLS, IMPLIES, MAKERS, SAME_NAME, TOOLS, inventedQualifications } from "./known-names";

export { inventedFigures };

// Motivation vs Logic:
// Motivation: a rewrite can add a figure, a tool or an employer that the person never claimed.
// Logic: every rewritten block names its sources. Code compares figures (including "five" and "5"), and names, with those sources only.
// This is exact for figures. For names it is a strong filter, not proof; the model claim check and the person's own reading come after it.

const BENEFIT = /(?:,?\s+(?:in order )?to|,?\s+thereby|,)\s+(?:further |significantly |greatly |better )?((?:improv|streamlin|enhanc|ensur|optimi[sz]|boost|strengthen|maximi[sz]|foster|accelerat|elevat|facilitat)[a-z]*)\b/gi;

/** "Ran weekly reviews to improve reliability" claims a purpose. It counts only when the person's own text says so. */
export function inventedPurpose(source: string, rewrite: string): Array<{ clause: string; at: number }> {
  const known = source.toLowerCase();
  return [...rewrite.matchAll(BENEFIT)].filter((match) => !known.includes(match[1].toLowerCase().slice(0, 6))).map((match) => ({ clause: match[0].replace(/^[,\s]+/, ""), at: match.index }));
}

/** Words that need the clause after them: "used to...", "the ability to...", "working to...". */
const NEEDS_MORE = /(?:\b(?:led|built|made|able|unable|keen|ready|eager|happy|willing|free|set|due|likely|ability|abilities|capacity|opportunity|chance|commitment|desire|drive|effort|efforts|aim|goal|plan|passion|responsibility|need|way|ways|how|which|who|that|and|or|of|for|with|in|on|at|by|as|is|are|was|were|be|been|helps?|aims?|seeks?|works?|strives?|continues?|wants?|tries|try|working|looking|helping|aiming|seeking|striving|trying|wanting|hoping|continuing)|ed)$/i;

/**
 * Cuts such a clause when it simply ends the sentence and a whole sentence is left. Anything else stays as it is for the check, which sends it
 * back to the person's own wording: a figure, more after the clause, or words that need it ("dedicated to improving", "used to improve").
 */
export function withoutPurpose(source: string, rewrite: string): string {
  return splitSentences(rewrite).map((sentence) => {
    const found = inventedPurpose(source, sentence)[0];
    if (!found || found.at < 12) return sentence;
    const kept = sentence.slice(0, found.at);
    const tail = sentence.slice(found.at).replace(/^[,\s]+/, "");
    const verb = found.clause.match(/\S+$/)![0];
    // "To improve" and ", improving" are purposes. After "to", "improving" and "improved" belong to the word before; ", improve" is one of a list.
    const purpose = /^(?:in order )?to\b/i.test(tail) ? !/(?:ing|ed)$/i.test(verb) : /ing$/i.test(verb);
    if (!purpose || NEEDS_MORE.test(kept) || /[,;:\d]|\band \w+ing\b/.test(tail)) return sentence;
    return `${kept}${/[.!?]$/.exec(sentence)?.[0] ?? ""}`;
  }).join(" ");
}

const COMMON_CAPITALS = new Set(["i", "a", "an", "the", "my", "at", "as", "in", "on", "with", "for", "and", "to", "of", "by", "from", "this", "that", "i'm", "i've", "i'd", "i'll", "dear", "kind", "regards", "yours", "sincerely", "hiring", "manager", "team", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
const word = (value: string) => value.toLowerCase().replace(/[’']s$/, "").replace(/[^\p{L}\p{N}+#]/gu, "");

const SMALL_WORDS = new Set(["a", "an", "the", "of", "and", "for", "in", "on", "at", "to", "with", "from", "by", "or", "as", "is", "live", "over", "through", "beyond", "ahead"]);
const ENDINGS = /^(?:|s|es|e|ed|er|ers|ing|ion|ions|ment|al|n|an|ian|y|ies|ist)$/;
/** "Nurse" and "Nursing", "Victoria" and "Victorian": one word with two everyday endings. */
function sameStem(a: string, b: string): boolean {
  let shared = 0;
  while (shared < a.length && a[shared] === b[shared]) shared += 1;
  return shared >= 4 && ENDINGS.test(a.slice(shared)) && ENDINGS.test(b.slice(shared));
}
const initials = (words: string[]) => words.map((item) => item[0]).join("").toLowerCase();

/** What the allowed text names, as whole words. "Java" is not in "JavaScript". */
function vocabulary(allowed: string) {
  const phrases = allowed.split(/[\n,;:|()]+|[.!?]\s/).map((phrase) => phrase.split(/[\s/–—-]+/).filter((item) => /[\p{L}\p{N}]/u.test(item)));
  const known = new Set<string>();
  for (const phrase of [...phrases, ...allowed.split(/[\s,;:|()]+/).map((item) => [item])]) {
    phrase.map(word).forEach((key, i, all) => {
      for (const form of [key, key.replace(/(\p{L}{2})\d+$/u, "$1"), i ? all[i - 1] + key : key]) if (form) known.add(form);
    });
  }
  for (const names of SAME_NAME) if (names.some((name) => known.has(name) && !COMMON_WORD_TOOLS.has(name) && !EVERYDAY_TOOLS.has(name))) names.forEach((name) => known.add(name));
  for (const [shown, name] of IMPLIES) if ([...known].some((key) => shown.test(key))) known.add(name);
  const starts = phrases.flatMap((phrase) => [initials(phrase), initials(phrase.filter((item) => !SMALL_WORDS.has(item.toLowerCase())))]);
  const capitalStarts = phrases.map((phrase) => phrase.map((item) => (/^\p{Lu}/u.test(item) ? item[0].toLowerCase() : " ")).join(""));
  const acronyms = new Set((allowed.match(/\b\p{Lu}{2,6}\b/gu) ?? []).map((item) => item.toLowerCase()));
  return {
    acronyms,
    has: (key: string) => known.has(key) || known.has(`${key}s`) || (key.endsWith("s") && known.has(key.slice(0, -1))),
    alike: (key: string) => [...known].some((item) => item[0] === key[0] && sameStem(item, key)),
    /** "BAS" is supported by "business activity statement". Two letters need the capitals too. */
    spelledOut: (key: string, bare: string) => key.length > 1 && (key.length > 2 || bare.includes("&") ? starts : capitalStarts).some((item) => item.includes(key)),
    /** An everyday word counts as the tool only when it is written as a name, or stands where a tool stands: "excel, word" or "using excel". */
    asName: (name: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, "u").test(allowed)
      || new RegExp(`(?:^|[,;\\n(/•]|\\b(?:used|using|in|with|ms|microsoft|and))\\s*${name}\\s*(?=$|[,;\\n)/.]|(?:and|or|for|to|on)\\b)`, "im").test(allowed),
  };
}

/** Names, products, acronyms and tools in the rewrite that none of the allowed text contains. */
export function inventedNames(allowed: string, rewrite: string): string[] {
  const known = vocabulary(allowed);
  const bad = new Set<string>();
  for (const sentence of splitSentences(rewrite).flatMap((item) => item.split(/(?<=:)\s+/))) {
    const tokens = sentence.split(/[\s/(),;|–—]+/).map((token) => token.replace(/^(?!\.net)[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/giu, "")).filter(Boolean);
    const capital = (index: number) => /^\p{Lu}/u.test(tokens[index] ?? "");
    const check = (bare: string, index: number, first: boolean) => {
      const key = word(bare);
      const next = word(tokens[index + 1] ?? "");
      const tool = key.replace(/(\p{L}{2})\d+$/u, "$1");
      const pair = `${key}${next}`;
      if (MAKERS[key]?.has(next)) return;
      if (next && TOOLS.has(pair)) { if (!known.has(pair)) bad.add(`${bare} ${tokens[index + 1]}`); return; }
      if (TOOLS.has(tool) || TOOLS.has(bare.toLowerCase())) { if (!known.has(key) && !known.has(tool)) bad.add(bare); return; }
      if (/^\p{Lu}/u.test(bare) && (EVERYDAY_TOOLS.has(key) || COMMON_WORD_TOOLS.has(key))) {
        const found = first ? COMMON_WORD_TOOLS.has(key) || SMALL_WORDS.has(next) || known.has(key) : known.asName(bare) || SAME_NAME.some((names) => names.includes(key) && names.some((name) => TOOLS.has(name) && known.has(name)));
        if (!found) bad.add(bare);
        return;
      }
      if (/^[RC]$/.test(bare) && /^(?:in|with|using|and|or)$/i.test(tokens[index - 1] ?? "") && !known.asName(bare)) { bad.add(bare); return; }
      const inner = /\p{Ll}\p{Lu}|[.+#]\p{L}|\p{L}[+#]|\p{Lu}{2,}/u.test(bare);
      // The first word of a sentence is capitalised by grammar, so only an unusual shape (acronym, camel case) counts there.
      if (!inner && (!/^\p{Lu}/u.test(bare) || first)) return;
      if (key.length < 2 || COMMON_CAPITALS.has(key) || known.has(key) || known.has(key.replace(/js$/, "")) || known.spelledOut(key, bare) || (!inner && known.alike(key))) return;
      // "Registered Nurse" is supported by "RN".
      let [from, to] = [index, index];
      while (capital(from - 1)) from -= 1;
      while (capital(to + 1)) to += 1;
      const run = tokens.slice(from, to + 1);
      if (run.some((_, start) => run.some((__, end) => end > start && start <= index - from && end >= index - from && known.acronyms.has(initials(run.slice(start, end + 1)))))) return;
      bad.add(bare);
    };
    tokens.forEach((token, index) => {
      const parts = token.split("-").filter(Boolean);
      if (parts.length < 2 || known.has(word(token))) check(token, index, index === 0);
      else for (const [i, part] of parts.entries()) check(part, index, index === 0 && i === 0);
    });
  }
  return [...bad];
}

/** The job a letter is for. Its names may be mentioned, but it proves nothing about the person. */
export type Advert = { text: string; /** The employer and job title. */ job: string };
const advertOf = (context: string | Advert): Advert => (typeof context === "string" ? { text: context, job: "" } : context);

const FIRST_PERSON = /\bI\b|\b(?:[Mm]y|me|mine|[Ww]e|[Oo]ur)\b/;
const NOT_A_CLAIM = /\bI(?:['’](?:d|m|ve|ll))?(?: (?:am|was|would|will|can|could|do|have|had|also|really|particularly|especially|always|very|be))* (?:keen|eager|excited|interested|drawn|attracted|applying|apply|applied|writing|write|hope|hoping|look forward|looking|want|wish|plan|see|saw|note|noticed|read|understand|happy|glad|ready|willing|not|never|yet to|new to|learn|welcome)\b|\bI(?:['’]d| would) (?:like|love)\b|\bI (?:haven|don)['’]t\b|\b[Mm]y (?:interest|application|next|goal|aim|hope|wish|resume)\b|\b(?:attracts?|attracted|draws?|drew|interests?|excites?|appeals? to|new to) me\b/g;
const ABOUT_THE_JOB = /\b(?:you|your|yours|role|position|job|advert\w*|posting|vacancy|team|asks?|needs?|requires?|looking for|learn\w*|opportunity)\b/i;
const DID = "(?:\\w+ed|led|ran|built|held|wrote|taught|grew|won|kept|made|sold|took|gave|oversaw|did|drove)";

/** Whether a letter sentence says the person has or did something that only the advertisement names. "Your team uses Go" and "I have not used Go" do not. */
function claims(sentence: string, name: string, skill: boolean): boolean {
  if (!skill) {
    const at = new RegExp(`\\bI(?:['’]ve| have(?! an? )| also| previously| recently)* (?:${DID}\\b[^,;]*\\b(?:at|for|with|in)\\s+(?:the\\s+)?|(?:hold|have|completed|earned|gained)\\s+(?:an?|my|the)\\s+(?:[^,;]*\\s)?)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
    return at.test(sentence) && !ABOUT_THE_JOB.test(sentence) && !sentence.match(NOT_A_CLAIM);
  }
  const parts = sentence.split(/;\s+|,?\s+(?:but|and|while|though|although|so)\s+(?=(?:I|my)\b)|,\s+(?=(?:I|my)\b)/);
  const index = parts.findIndex((part) => part.includes(name));
  const aside = (part: string) => ABOUT_THE_JOB.test(part) || Boolean(part.match(NOT_A_CLAIM));
  // "You use Go, and I have used it for years" claims it in the next part.
  const own = index >= 0 && aside(parts[index]) && !/\b(?:it|this|that|these|those|them|both|which|same)\b/i.test(parts[index + 1] ?? "") ? parts[index] : sentence;
  return !aside(own) || FIRST_PERSON.test(own.replace(NOT_A_CLAIM, " "));
}

function borrowedFromAdvert(profile: string, advert: Advert, text: string): string[] {
  const job = new Set(advert.job.split(/[\s/(),-]+/).map(word));
  return [...new Set(splitSentences(text).flatMap((sentence) => [
    ...inventedNames(profile, sentence).filter((name) => {
      const key = word(name.replace(/\s/g, ""));
      const skill = !job.has(key) && (TOOLS.has(key) || EVERYDAY_TOOLS.has(key) || COMMON_WORD_TOOLS.has(key) || /\p{Ll}\p{Lu}|[+#.]|^\p{Lu}{1,}s?$/u.test(name));
      return claims(sentence, name, skill);
    }),
    ...inventedQualifications(profile, sentence).filter((name) => claims(sentence, name, true)),
  ]))];
}

export type BlockProblem = { blockId: string; text: string; problem: string };

/**
 * Checks one rewritten block. `context` is text whose names may be mentioned but which proves nothing about the person,
 * such as the job advertisement: naming the employer is fine, taking its figures is not.
 */
export function checkBlock(block: TextBlock, facts: FactSnapshot, context: string | Advert = ""): BlockProblem | null {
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
  const profile = [facts.name, ...allSourceIds(facts).map((id) => sourceText(facts, id))].join("\n");
  // A letter also says what the team or the role does, so there only sentences about the person count.
  const charge = context === "" ? inventedAuthority(source, block.text) : splitSentences(block.text).filter((sentence) => FIRST_PERSON.test(sentence) && !ABOUT_THE_JOB.test(sentence) && !NOT_A_CLAIM.test(sentence)).flatMap((sentence) => inventedAuthority(profile, sentence));
  if (charge.length) return fail(`The facts do not say the person was in charge ("${charge[0]}"). Use the profile's own verb.`);
  const advert = advertOf(context);
  const names = [...new Set([...inventedNames([profile, advert.text, advert.job].join("\n"), block.text), ...inventedQualifications([profile, advert.text, advert.job].join("\n"), block.text)])];
  if (names.length) return fail(`These are not in the profile: ${names.join(", ")}.`);
  const borrowed = context === "" ? [] : borrowedFromAdvert(profile, advert, block.text);
  if (borrowed.length) return fail(`Only the advertisement mentions these, so the letter must not claim them: ${borrowed.join(", ")}.`);
  return null;
}

export function allBlocks(content: ContentDoc): TextBlock[] {
  return [
    ...(content.summary ? [content.summary] : []), ...content.experience.flatMap((item) => item.bullets), ...content.projects.flatMap((item) => item.bullets), ...(content.letter?.paragraphs ?? []),
  ];
}

/** A resume is checked against the profile alone. */
const contextFor = (content: ContentDoc, context: string | Advert) => (content.kind === "letter" ? context || " " : "");

export function checkContent(content: ContentDoc, facts: FactSnapshot, context: string | Advert = ""): BlockProblem[] {
  return allBlocks(content).map((block) => checkBlock(block, facts, contextFor(content, context))).filter((item): item is BlockProblem => Boolean(item));
}

/**
 * Removes wording that failed twice. A bullet goes back to the person's own words (or the previous approved wording); a letter
 * paragraph loses only the sentences that fail. Returns what changed so the person is told.
 */
export function repairContent(content: ContentDoc, facts: FactSnapshot, problems: BlockProblem[], context: string | Advert = "", previous?: ContentDoc | null): { content: ContentDoc; notes: string[] } {
  if (!problems.length) return { content, notes: [] };
  const bad = new Set(problems.map((item) => item.blockId));
  const old = new Map(previous ? allBlocks(previous).map((block) => [block.id, block]) : []);
  const oldPasses = (id: string) => { const block = old.get(id); return block && !checkBlock(block, facts, contextFor(content, context)) ? block : null; };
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
      const kept = splitSentences(block.text).filter((sentence) => !checkBlock({ ...block, text: sentence }, facts, contextFor(content, context)));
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
