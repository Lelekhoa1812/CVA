import { z } from "zod";
import { extractJsonCandidate } from "@/lib/ai";
import { dataBlock } from "@/lib/prompt-data";
import { splitSentences } from "@/lib/text/sentences";
import { bodyWords, factParagraphs } from "./content";
import { allSourceIds, sourceText } from "./facts";
import { allBlocks, checkBlock, checkContent, sourceReplacement, type Advert, type BlockProblem } from "./grounding";
import { personalClaims, splitLetterClauses } from "./specificity";
import { languageNamed } from "./heading-words";
import { readLenientJson } from "./lenient-json";
import type { AgentDeps } from "./agent";
import type { ContentDoc, FactSnapshot, TextBlock } from "./types";

// Motivation vs Logic:
// Motivation: letters printed claims the profile does not hold with only a warning beside them, and recited the advertisement back to the employer.
// Logic: every sentence is judged by itself. A model must copy the words of the profile that prove it, and code checks those words are there. A
// sentence that fails is written again once, then replaced by a proven version or taken out. Nothing is printed on the strength of a warning.

export type Verdict = { sentence: string; problem: string; better: string; cutAt?: string; sourceFallback?: boolean };

const text = z.string().catch("").default("");
const sentenceNumber = z.union([z.number(), z.string().regex(/^[1-9]\d*$/).transform(Number)]).pipe(z.number().int().positive());
const reply = z.object({ sentences: z.array(z.object({ n: sentenceNumber, claims: text, proof: text, verdict: z.string().trim().toLowerCase().pipe(z.enum(["proved", "part", "none", "no claim"])), unproved: text, better: text })).min(1) });

const HOLLOW = new RegExp([
  // A letter that talks about how it was written.
  "\\bI (?:have )?(?:therefore |deliberately )?(?:have )?not claimed\\b", "\\bfactual basis (?:of|for) (?:my|this)\\b", "\\bgaps set out (?:above|below)\\b", "\\bI would not present\\b",
  "\\b(?:align\\w*|match\\w*|correspond\\w*|fits?)(?: \\w+){0,2} (?:with|to)? ?(?:the|your|this|what) (?:\\w+['’]?s? ){0,2}(?:requirements?|needs?|roles?|position|criteria|team|focus|goals?|emphasis|priorities)\\b",
  "\\balign\\w*(?: \\w+){0,2} with\\b",
  "\\b(?:your|the|this) (?:role|position|team|advert\\w*|job|posting)(?: also)? (?:requires?|needs?|calls for|asks for|demands?|seeks?)\\b", "\\bas (?:required|requested|outlined|described|listed)\\b", "\\bYou (?:also )?(?:need|require|seek|ask for|are looking for|are seeking)\\b",
  "\\bis (?:essential|crucial|vital|paramount|key)\\b", "\\b(?:These|This|Both|Such|Those|My) [^.,]{0,50}\\b(?:demonstrat\\w+|showcas\\w+|equips?|equipped|prepares? me|prepared me|positions? me|underscores?|highlights? my|reflects? my)\\b",
  "\\b(?:applicable|transferable|relevant|suited|valuable) to (?:your|the|this)\\b", "\\bmy ability to\\b", "\\b(?:address(?:es|ing)?|supports?|meets?|meeting|answers?|satisf(?:y|ies)) (?:your|the|this|these) (?:\\w+ ){0,3}(?:needs?|requirements?|criteria)\\b", "\\bresonates?\\b", "\\b(?:showing|demonstrating|showcasing|reflecting|proving) (?:my|an?) (?:\\w+ ){0,3}(?:experience|expertise|capabilit(?:y|ies)|capacity|understanding)\\b", "\\b(?:This|That|These|The|My) (?:\\w+ ){0,3}(?:taught|gave|showed) me\\b", "\\b(?:skills?|habits?|experience|practices?|lessons?) (?:that|which|I) (?:now |also |directly |would )?(?:appl(?:y|ies)|translates?|transfers?|brings?|carr(?:y|ies))\\b", "\\b(?:showing|demonstrating|proving|highlighting|reflecting) (?:my |strong |a )?(?:\\w+ ){0,2}(?:reliability|attention|commitment|ability|dedication|skills?|leadership|adaptability|initiative)\\b", "\\ba (?:core|key|vital|critical) (?:need|requirement|part|skill) (?:for|of) (?:your|the)\\b", "\\bI am (?:confident|well[- ]suited|ideally|uniquely|well[- ]placed)\\b", "\\bI (?:am|have been) (?:a )?(?:passionate|driven|highly)\\b",
].join("|"), "i");

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, " ").trim();
const LITTLE = new Set("the and for with from that this was were has had have are been being its into over when which who while also then than each per both all any our your their his her she they not".split(" "));
const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => !LITTLE.has(word)).map((word) => word.slice(0, 5));
const profileOf = (facts: FactSnapshot) => [facts.name, ...allSourceIds(facts).map((id) => sourceText(facts, id))].join("\n");
const share = (text: string, known: Set<string>) => { const list = words(text); return list.length ? list.filter((word) => known.has(word)).length / list.length : 0; };
/** Judged on a whole letter: a single short sentence may hold none of these words. These rules read English only. */
const english = (text: string) => text.split(/\s+/).length < 25 ? !/[^\u0000-\u024f\u2000-\u206f\u20a0-\u20bf]/.test(text) : (text.match(/\b(?:the|and|of|to|for|with|at|my|I|from|have|was)\b/g) ?? []).length >= text.split(/\s+/).length * 0.1;
const bodyOf = (content: ContentDoc) => (content.letter?.paragraphs ?? []).map((item) => item.text).join(" ");
const CLAIM = /\bI\b|\b[Mm]y\b|\b[Mm]e\b/;
/** An honest gap is a claim about what is missing, so nothing in the profile can prove it. */
const GAP = /\b(?:not|never|no|yet to|new to me)\b|n['’]t\b/i;
/** "While I have not led one, I successfully applied the same principles" admits a gap and then claims to fill it. */
const THEN_CLAIMS = /\bI (?:(?:have|had)(?! not\b| never\b| no\b) |(?:successfully|also|regularly|consistently|effectively) )?(?:(?:successfully|also|regularly|consistently|effectively) )?(?:[a-z]{3,}ed|led|built|ran|held|wrote|taught|grew|won|drove|oversaw|brought)\b|\bmy (?:work|role|experience|background|time)\b[^.]*\b(?:involved|included|gave|built|developed|required)\b/i;
const honestGap = (sentence: string) => GAP.test(sentence) && !/\bnot only\b/i.test(sentence) && !THEN_CLAIMS.test(sentence);
const COURTESY = /\bI (?:am (?:applying|writing)|would|look forward|hope|want|welcome|apply)\b|\bI['’]d\b|\b[Tt]hank you\b/;

/** What a sentence says up to where it goes wrong, when that still stands by itself. */
function upTo(sentence: string, at: number): string {
  const head = sentence.slice(0, at);
  const stop = Math.max(head.lastIndexOf(","), head.lastIndexOf(";"), head.lastIndexOf(" – "));
  const kept = stop > 30 ? head.slice(0, stop).replace(/\s+(?:and|which|while|with)$/i, "").trim() : "";
  return kept && CLAIM.test(kept) && kept.split(/\s+/).length >= 6 ? `${kept}.` : "";
}

/** Sentences that recite the advertisement or praise the person without telling anything. */
export function hollowSentences(content: ContentDoc): Verdict[] {
  if (!english(bodyOf(content))) return [];
  return (content.letter?.paragraphs ?? []).flatMap((block) => splitSentences(block.text)).flatMap((sentence) => {
    const at = sentence.search(HOLLOW);
    if (at < 0 || (COURTESY.test(sentence) && !/\b(?:align|demonstrat|confident|suited)/i.test(sentence))) return [];
    return [{ sentence, problem: "This recites the advertisement or claims a fit. Tell a piece of work and its result instead, and let the reader draw the link.", better: upTo(sentence, at) }];
  });
}

/** A sentence that only makes sense after the one before it. */
const LEANS = /^(?:It|They) (?!would\b|is a pleasure\b)|^(?:This|That|These|Those)(?: \w+)? (?:involved|included|meant|gave|taught|showed|required|was)\b|^There,/;

/** "Clinical governance: " at the start of a paragraph that answers one selection criterion. */
const LABEL = /^[\p{Lu}][^:.!?]{2,70}:\s+/u;

/** A criterion copied out after its label tells the reader nothing. The paragraph goes straight to the example. */
export function dropRecital(content: ContentDoc, advert: Advert): ContentDoc {
  if (!content.letter) return content;
  const known = new Set(words(advert.text));
  const next = structuredClone(content);
  for (const block of next.letter!.paragraphs) {
    const [first, ...rest] = splitSentences(block.text);
    const label = first?.match(LABEL)?.[0];
    if (!label || !rest.length || /\b(?:I|my|me)\b/i.test(first) || share(first.slice(label.length), known) < 0.75) continue;
    block.text = [`${label}${rest[0]}`, ...rest.slice(1)].join(" ");
  }
  return next;
}

/** Asks for the proof of each sentence and checks that proof. Throws when no usable answer comes back. */
export async function proveLetter(deps: AgentDeps, args: { content: ContentDoc; facts: FactSnapshot; advert: Advert; signal?: AbortSignal; /** Errors such as a lost worker lease must not turn into a fallback. */ isFatal?: (error: unknown) => boolean; /** Told when no model could check part of the letter, so code judged it. */ onUnchecked?: () => void }): Promise<Verdict[]> {
  const sentences = (args.content.letter?.paragraphs ?? []).flatMap((block) => splitSentences(block.text));
  if (!sentences.length) return [];
  // A long letter is checked in parts side by side. In one piece the answer took longer than the time allowed, and nothing was checked.
  const size = Math.ceil(sentences.length / Math.ceil(sentences.length / 10));
  const parts = Array.from({ length: Math.ceil(sentences.length / size) }, (_, i) => sentences.slice(i * size, (i + 1) * size));
  // A part nobody could check is asked once of another model. After that, code keeps only what the profile nearly says word for word.
  const check = (part: string[]) => provePart(deps, args, part).catch((error) => { args.signal?.throwIfAborted(); if (args.isFatal?.(error)) throw error; return provePart(deps, args, part, true); })
    .catch((error) => { args.signal?.throwIfAborted(); if (args.isFatal?.(error)) throw error; args.onUnchecked?.(); return unprovable(args.content, args.facts, part); });
  return (await Promise.all(parts.map(check))).flat();
}

function copiedLetterSentence(sentence: string, block: TextBlock, facts: FactSnapshot): boolean {
  const key = (value: string) => value.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return block.sourceIds.some((id) => {
    const experience = facts.experience.find((item) => item.id === id);
    const project = facts.projects.find((item) => item.id === id);
    const value = key(sentence);
    const prefixes = ["i ", ...(experience?.company ? [`at ${key(experience.company)} i `] : []), ...(project?.name ? [`for ${key(project.name)} i `] : [])];
    const alternatives = [value, ...prefixes.filter((prefix) => value.startsWith(prefix)).map((prefix) => value.slice(prefix.length))];
    return sourceText(facts, id).split(/\n+/).flatMap((part) => splitSentences(part)).some((part) => alternatives.includes(key(part)));
  });
}

/** Without proof, keep only recognized non-claims and whole sentences copied from their cited facts. */
export function unprovable(content: ContentDoc, facts: FactSnapshot, sentences = (content.letter?.paragraphs ?? []).flatMap((block) => splitSentences(block.text))): Verdict[] {
  const blocks = content.letter?.paragraphs ?? [];
  const clauses = (block: TextBlock) => splitSentences(block.text).flatMap(splitLetterClauses);
  return sentences.flatMap(splitLetterClauses).filter((sentence) => {
    if (honestGap(sentence) && !personalClaims(sentence).length) return false;
    if (COURTESY.test(sentence) && !personalClaims(sentence).length && !THEN_CLAIMS.test(sentence) && !/\bmy (?:work|experience|role|responsibilities|career|background|duties|projects|skills)\b/i.test(sentence) && !/\d/.test(sentence)) return false;
    if (/^\s*(?:your|the (?:role|position|employer|team|company))\b/i.test(sentence) && !CLAIM.test(sentence)) return false;
    const containing = blocks.filter((block) => clauses(block).includes(sentence));
    return !containing.length || !containing.every((block) => copiedLetterSentence(sentence, block, facts));
  }).map((sentence) => {
    const containing = blocks.filter((block) => clauses(block).includes(sentence));
    const better = containing.length === 1 ? sourceReplacement(containing[0], facts, sentence) : "";
    return { sentence, problem: "This could not be checked against the profile. Say only what a fact there says.", better, sourceFallback: Boolean(better) };
  });
}

async function provePart(deps: AgentDeps, args: { content: ContentDoc; facts: FactSnapshot; signal?: AbortSignal }, sentences: string[], again = false): Promise<Verdict[]> {
  // The word lists below read English. A letter in another language is judged by the model alone.
  const readable = english(bodyOf(args.content));
  const profile = profileOf(args.facts);
  const prompt = `You check a cover letter before it is sent. For every numbered sentence, find the proof in the facts about the person.

${dataBlock("Facts about the person", profile, 30_000)}
${dataBlock("Sentences", sentences.map((item, i) => `${i + 1}. ${item}`).join("\n"), 12_000)}

For each sentence give:
- "claims": what it says the person did, has, knows or is. Empty when it only says what they apply for, hope for or want, thanks someone, says what they have NOT done, or describes the employer.
- "proof": the words copied exactly from the facts that show it. Empty when there are none.
- "verdict": "proved" when the facts say the same thing, in these or other words. "part" when some of it is not in the facts. "none" when nothing in the facts says it. "no claim" when "claims" is empty.
- "unproved": only for "part" and "none": the words of the sentence, copied exactly, that the facts do not say. A listed skill proves they have the skill, not where they used it. A language proves no level unless a level is given. Doing one thing does not prove ability in something similar, and work done at one employer does not prove it at another.
Read the end of each sentence and its describing words with care. A speed, period, manner, size, difficulty, purpose or result that the facts do not give ("efficiently", "within a year", "complex", "resolving problems", "to inform decisions") makes the sentence "part".
- "better": only for "part": the sentence again in its own language, first person, with only what the facts say.
Return only JSON: {"sentences":[{"n":1,"claims":"","proof":"","verdict":"proved|part|none|no claim","unproved":"","better":""}]}`;
  const answer = reply.parse(readLenientJson(extractJsonCandidate(await deps.complete({ purpose: "proof", prompt, again, signal: args.signal }))));
  const indices = new Set(answer.sentences.map((item) => item.n));
  if (answer.sentences.length !== sentences.length || indices.size !== sentences.length || sentences.some((_, i) => !indices.has(i + 1))) throw new SyntaxError("Some sentences were not checked exactly once");
  if (answer.sentences.some((item) => item.verdict === "no claim" ? Boolean(item.claims.trim()) : !item.claims.trim() || (item.verdict === "proved" && !item.proof.trim()))) throw new SyntaxError("The sentence verdicts do not match their claims or proof");
  const all = plain(profile);
  // One job, project or list at a time: words that are true of two different jobs prove nothing together.
  const entries = allSourceIds(args.facts).map((id) => new Set(words(sourceText(args.facts, id))));
  const told = (part: string) => Math.max(0, ...entries.map((entry) => share(part, entry)));
  // Shared words are not enough to overrule a doubt: "I coached my supervisor" uses the words of "My supervisor coached me".
  const lines = allSourceIds(args.facts).flatMap((id) => sourceText(args.facts, id).split(/\n+/).flatMap((part) => splitSentences(part)));
  const inOrder = (text: string) => ` ${plain(text).replace(/\./g, " ").replace(/\s+/g, " ").trim()} `;
  const saidAsWritten = (part: string, sentence: string) => lines.some((line) => inOrder(line).includes(inOrder(part)) && (!GAP.test(line) || GAP.test(sentence)));
  return answer.sentences.flatMap(({ n, claims, proof, verdict, unproved, better }) => {
    const sentence = sentences[n - 1];
    if (!sentence || honestGap(sentence) || (COURTESY.test(sentence) && !claims.trim())) return [];
    const bad = unproved.trim();
    if (/^(?:part|none)/i.test(verdict)) {
      // The model doubts words the profile says in that very order, or its better sentence is the same one.
      if (readable && words(bad).length && saidAsWritten(bad, sentence)) return [];
      if (plain(better) === plain(sentence)) return [];
      const at = bad ? sentence.toLowerCase().indexOf(bad.toLowerCase()) : -1;
      return [{ sentence, problem: bad ? `The profile does not say "${bad.slice(0, 120)}". Leave it out, or use what the profile does say.` : "Nothing in the profile proves this. Use a fact that is there.", better: better.trim() || (at > 0 ? upTo(sentence, at) : "") }];
    }
    // "Proved" stands only when the proof is really there.
    const shown = Boolean(proof.trim()) && (all.includes(plain(proof)) || told(proof) >= 0.8);
    if (!readable || !claims.trim() || shown || !CLAIM.test(sentence) || told(sentence) >= 0.5) return [];
    return [{ sentence, problem: "Nothing in the profile proves this. Use a fact that is there.", better: better.trim() }];
  });
}

const lineReply = z.object({ lines: z.array(z.object({ n: sentenceNumber, added: z.string() })).min(1) });

type ResumeProofArgs = { content: ContentDoc; facts: FactSnapshot; previous?: ContentDoc | null; signal?: AbortSignal; isFatal?: (error: unknown) => boolean };
function resumeProofLines(args: ResumeProofArgs) {
  const old = new Map(args.previous ? allBlocks(args.previous).map((block) => [block.id, block]) : []);
  const sources = (block: TextBlock) => [...block.sourceIds].sort().join("\0");
  return allBlocks(args.content).filter((block) => {
    const before = old.get(block.id);
    return block.origin === "rewritten" && !(before && before.text === block.text && sources(before) === sources(block));
  })
    .flatMap((block) => splitSentences(block.text).map((sentence) => ({ block, sentence, source: block.sourceIds.map((id) => sourceText(args.facts, id)).filter(Boolean).join("\n") })));
}
type ResumeProofLine = ReturnType<typeof resumeProofLines>[number];
// A whole source sentence can be kept verbatim; a matching fragment alone may be negated or describe different work.
function exactSourceSentence(line: ResumeProofLine) {
  const key = (value: string) => plain(value).replace(/\.+$/, "").trim();
  const sentence = key(line.sentence);
  return Boolean(sentence) && line.source.split(/\n+/).flatMap((part) => splitSentences(part)).some((part) => key(part) === sentence);
}
function unprovedPart(part: ResumeProofLine[]): BlockProblem[] {
  return part.filter((line) => !exactSourceSentence(line)).map((line) => ({ blockId: line.block.id, text: line.block.text, problem: "This could not be checked against the profile. Say only what a fact there says." }));
}
/** Used when a proof cannot even be started, such as when the model-call budget is exhausted. */
export function unprovedLines(args: ResumeProofArgs): { problems: BlockProblem[]; checked: false } {
  return { problems: unprovedPart(resumeProofLines(args)), checked: false };
}

/**
 * Each rewritten resume line is held against the facts it was rewritten from, and only those, so two true things cannot be joined
 * into a third that nobody said. A line that says more goes back to the person's own words.
 */
export async function proveLines(deps: AgentDeps, args: ResumeProofArgs): Promise<{ problems: BlockProblem[]; checked: boolean }> {
  const lines = resumeProofLines(args);
  let checked = true;
  const ask = async (part: typeof lines, again: boolean): Promise<BlockProblem[]> => {
    // The same facts are written out once, however many lines came from them.
    const sources = [...new Set(part.map((line) => line.source))];
    const prompt = `You check resume lines against the facts they were rewritten from. Compare each numbered line only with the facts it names.

${sources.map((source, i) => dataBlock(`Facts ${i + 1}`, source, 12_000)).join("\n")}
${dataBlock("Lines", part.map((line, i) => `${i + 1}. (facts ${sources.indexOf(line.source) + 1}) ${line.sentence}`).join("\n"), 12_000)}

For each line give "added": the words of the line, copied exactly, that say more than its facts do. That means a duty, object, tool, field, amount, result, skill or level that is not there, or two separate facts joined into a claim that neither makes. Other words for the same thing, a new order, a shorter line, another tense or another language add nothing. Use an empty string when nothing is added.
Return only JSON, with every line: {"lines":[{"n":1,"added":""}]}`;
    const answer = lineReply.parse(readLenientJson(extractJsonCandidate(await deps.complete({ purpose: "proof", prompt, again, signal: args.signal }))));
    const added = new Map(answer.lines.map((item) => [item.n, item.added.trim()]));
    if (answer.lines.length !== part.length || added.size !== part.length || part.some((_, i) => !added.has(i + 1))) throw new SyntaxError("Some lines were not checked exactly once");
    return part.flatMap((line, i) => {
      const bad = added.get(i + 1)!;
      // A copied phrase may occur inside a negation or a different claim. Only a whole copied sentence overrides a doubtful verdict.
      if (!bad || exactSourceSentence(line)) return [];
      return [{ blockId: line.block.id, text: line.block.text, problem: `The facts do not say "${bad.slice(0, 120)}". Say only what they say.` }];
    });
  };
  // If both proof calls fail, preserve complete source sentences and restore other rewrites to the person's wording.
  const byCode = (part: typeof lines) => { checked = false; return unprovedPart(part); };
  const parts = Array.from({ length: Math.ceil(lines.length / 12) }, (_, i) => lines.slice(i * 12, (i + 1) * 12));
  const found = await Promise.all(parts.map((part) => ask(part, false).catch((error) => { args.signal?.throwIfAborted(); if (args.isFatal?.(error)) throw error; return ask(part, true); }).catch((error) => { args.signal?.throwIfAborted(); if (args.isFatal?.(error)) throw error; return byCode(part); })));
  return { problems: found.flat(), checked };
}

/** Replaces or takes out each sentence that failed, and says how many. A replacement goes through the same rules as any other sentence. */
export function settleLetter(content: ContentDoc, verdicts: Verdict[], facts: FactSnapshot, advert: Advert, job: { jobTitle: string; company: string }): { content: ContentDoc; removed: number; reworded: number; restored: number } {
  const next = structuredClone(content);
  if (!next.letter) return { content: next, removed: 0, reworded: 0, restored: 0 };
  const readable = english(bodyOf(content));
  const known = new Set(words(`${profileOf(facts)}\n${advert.job}`));
  const failed = new Map(verdicts.map((item) => [item.sentence, item]));
  let [removed, reworded, restored] = [0, 0, 0];
  const sound = (block: TextBlock, text: string, old: string, sourceFallback: boolean) => {
    const copied = sourceFallback && copiedLetterSentence(text, block, facts);
    return Boolean(text) && text !== old && (copied || text.split(/\s+/).length >= 5) && (copied || text.length <= old.length * 1.3) && !HOLLOW.test(text) && (copied || !readable || share(text, known) >= 0.6) && !checkBlock({ ...block, text }, facts, advert);
  };
  const told = new Set<string>();
  const kepts: Array<Set<string>> = [];
  next.letter.paragraphs = next.letter.paragraphs.flatMap((block) => {
    // The label of a criterion outlives the sentence it stood before.
    const label = block.text.match(LABEL)?.[0] ?? "";
    let dropped = false;
    const sentences = splitSentences(block.text).flatMap((sentence) => {
      const parts = splitLetterClauses(sentence);
      return parts.length > 1 && !failed.has(sentence) && parts.some((part) => failed.has(part)) ? parts : [sentence];
    });
    const kept = sentences.flatMap((sentence) => {
      // "It involved…" says nothing once the sentence it points back to has gone.
      if (dropped && LEANS.test(sentence)) { removed += 1; return []; }
      dropped = false;
      const fault = failed.get(sentence);
      let text = sentence;
      let changed = false;
      let fromSource = false;
      if (fault) {
        if (!sound(block, fault.better, sentence, Boolean(fault.sourceFallback))) { removed += 1; dropped = true; return []; }
        text = /[.!?]$/.test(fault.better) ? fault.better : `${fault.better}.`;
        changed = true;
        fromSource = Boolean(fault.sourceFallback);
      }
      const key = plain(text);
      // The same work told again in nearly the same words adds nothing.
      const own = words(text);
      if (told.has(key) || (own.length >= 3 && kepts.some((other) => share(text, other) >= 0.99))) { if (changed) removed += 1; return []; }
      told.add(key);
      kepts.push(new Set(own));
      if (changed) reworded += 1;
      if (fromSource) restored += 1;
      return [text];
    });
    return kept.length ? [{ ...block, text: `${kept[0].startsWith(label) ? "" : label}${kept.join(" ")}` }] : [];
  });
  const all = bodyOf(next);
  // A letter that no longer says what it is for would be useless.
  if (english(all) && next.letter.paragraphs.length && job.jobTitle && !all.toLowerCase().includes(job.jobTitle.toLowerCase().split(/[,(–-]/)[0].trim()))
    next.letter.paragraphs[0] = { ...next.letter.paragraphs[0], text: `I am applying for the ${job.jobTitle} role${job.company ? ` at ${job.company}` : ""}. ${next.letter.paragraphs[0].text}` };
  return { content: next, removed, reworded, restored };
}

/** Sentences that failed can leave a letter too thin to send. Lines from the profile that it has not told yet fill it, before the closing words. */
export function fillLetter(content: ContentDoc, facts: FactSnapshot, job: { jobTitle: string; jobText: string }, request: string): ContentDoc {
  const body = bodyOf(content);
  if (!content.letter || SHORT.test(request) || !english(body) || bodyWords(content) >= 120) return content;
  const more = factParagraphs(facts, `${job.jobTitle} ${job.jobText}`, body, 2).filter((block) => !checkBlock(block, facts, { text: job.jobText, job: job.jobTitle }));
  if (!more.length) return content;
  const next = structuredClone(content);
  const paragraphs = next.letter!.paragraphs;
  const closes = paragraphs.length > 1 && /\b(?:welcome|talk|discuss|thank|look forward|would (?:\w+ )?like)\b/i.test(paragraphs[paragraphs.length - 1].text);
  paragraphs.splice(closes ? -1 : paragraphs.length, 0, ...more);
  return next;
}

/** How much is wrong with a draft that code can see without asking a model. Of two drafts the one with less is used. */
export function draftFaults(content: ContentDoc, facts: FactSnapshot, advert: Advert, job: { jobTitle: string }, request: string): number {
  const hidden = english(bodyOf(content)) && (bodyOf(content).match(/\b(?:I|my|me)\b/g) ?? []).length < 3;
  return checkContent(content, facts, advert).length + hollowSentences(content).length + (tooShort(content, facts, request) ? 2 : 0) + (roleMissing(content, job.jobTitle) ? 1 : 0) + (hidden ? 3 : 0);
}

const SHORT = /\b(?:short\w*|brief|concise|one paragraph|\d+ words?|half|few(?:er)? words)\b/i;

/** A letter much shorter than the facts allow is asked for again. */
export function tooShort(content: ContentDoc, facts: FactSnapshot, request: string): string | null {
  const count = bodyWords(content);
  if (count >= 170 || SHORT.test(request) || profileOf(facts).split(/\s+/).length < 130) return null;
  return `The body has ${count} words. Write 200 to 280, by telling more of the facts and never by adding filler.`;
}

/** A letter that never says what it is for is asked for again. */
export function roleMissing(content: ContentDoc, jobTitle: string): string | null {
  const title = jobTitle.toLowerCase().split(/[,(–-]/)[0].trim();
  return title && !bodyOf(content).toLowerCase().includes(title) ? `The opening does not say which role this is for. Name it: ${jobTitle}.` : null;
}

const SIGN_OFF: Record<string, string> = { es: "Atentamente,", fr: "Cordialement,", de: "Mit freundlichen Grüßen,", it: "Cordiali saluti,", pt: "Atenciosamente,", nl: "Met vriendelijke groet,", sv: "Med vänliga hälsningar,", da: "Med venlig hilsen,", no: "Med vennlig hilsen,", nb: "Med vennlig hilsen,", fi: "Ystävällisin terveisin,", pl: "Z poważaniem,", cs: "S pozdravem,", vi: "Trân trọng,", id: "Hormat saya,", tr: "Saygılarımla,", hu: "Üdvözlettel,", ro: "Cu stimă,", hr: "S poštovanjem," };

const GREETING: Record<string, string> = { es: "Estimado equipo de selección:", fr: "Madame, Monsieur,", de: "Sehr geehrte Damen und Herren,", it: "Gentile team di selezione,", pt: "Prezada equipe de seleção,", nl: "Geacht selectieteam,", sv: "Hej,", da: "Kære rekrutteringsteam,", no: "Hei,", nb: "Hei,", fi: "Hei,", pl: "Szanowni Państwo,", cs: "Vážení,", hu: "Tisztelt Hölgyem/Uram!", ro: "Stimată echipă de recrutare,", hr: "Poštovani,", vi: "Kính gửi Quý công ty,", id: "Dengan hormat,", tr: "Sayın Yetkili," };

/** The person the letter is addressed to belongs in the address block too, and a letter in another language gets its own date and no English label. */
export function addressLetter(content: ContentDoc, request: string, company: string): ContentDoc {
  if (!content.letter) return content;
  const next = structuredClone(content);
  const letter = next.letter!;
  const named = letter.greeting.match(/^Dear ((?:Ms|Mr|Mrs|Mx|Dr|Prof(?:essor)?)\.? )?([\p{Lu}][\p{L}'’-]+(?: [\p{Lu}][\p{L}'’-]+)*)(?:, ([^,]{3,60}))?,$/u);
  if (named && !/^(?:Hiring|Recruit\w*|Selection|Sir|Madam|Team)\b/.test(named[2])) {
    const last = named[2].split(" ").pop()!;
    if (request.includes(last)) {
      const full = request.match(new RegExp(`((?:\\p{Lu}[\\p{L}'’-]+ ){1,2})${last.replace(/[^\p{L}'’-]/gu, "")}`, "u"))?.[0].replace(/^(?:Dear|To|Address|For|Ms|Mr|Mrs|Mx|Dr)\s+/g, "");
      const post = named[3] && request.toLowerCase().includes(named[3].toLowerCase()) ? named[3] : request.match(new RegExp(`${last}, ((?:\\p{Lu}[\\p{L}'’-]+|of|and|the|for)(?: (?:\\p{Lu}[\\p{L}'’-]+|of|and|the|for)){0,5})`, "u"))?.[1];
      letter.recipient = [`${named[1] ?? ""}${full && full.includes(" ") ? full : named[2]}`, ...(post ? [post] : []), ...(company ? [company] : [])];
      // The post belongs in the address. After a title such as Ms or Dr a greeting uses the surname.
      letter.greeting = `Dear ${named[1] ? `${named[1]}${last}` : named[2]},`;
    }
  }
  const body = bodyOf(next);
  const language = languageNamed(request);
  if (language && !english(body)) {
    letter.recipient = letter.recipient.filter((item) => item !== "Hiring team");
    if (/^(?:dear|to whom)\b/i.test(letter.greeting) && !named) letter.greeting = GREETING[language] ?? letter.greeting;
    if (/^(?:kind|best|warm|yours|sincerely|regards)/i.test(letter.closing)) letter.closing = SIGN_OFF[language] ?? letter.closing;
    letter.date = new Intl.DateTimeFormat(language === "no" ? "nb" : language, { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" }).format(new Date());
  }
  return next;
}
