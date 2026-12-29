import { inventedAuthority } from "@/lib/text/authority";
import { splitSentences } from "@/lib/text/sentences";
import type { ContentDoc, FactSnapshot, TextBlock } from "./types";
import { allSourceIds, sourceText, splitBullets } from "./facts";
import { inventedFigures } from "./figures";
import { personalClaims, splitLetterClauses, uncertainSpecificity } from "./specificity";
import { uncertainAgency } from "./agency";
import { uncertainLanguageRoles } from "./language-roles";
import { uncertainApproval } from "./approval-duty";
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
let lastVocabulary: { allowed: string; value: ReturnType<typeof readVocabulary> } | null = null;
/** The same profile is read once for a whole document, not once for each line. */
function vocabulary(allowed: string) {
  if (lastVocabulary?.allowed !== allowed) lastVocabulary = { allowed, value: readVocabulary(allowed) };
  return lastVocabulary!.value;
}
function readVocabulary(allowed: string) {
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

const EVERYDAY = new Set("about across after also been both each from have into more most over such than that their them then these they this those through time using very well were what when where which while will with work worked working would experience skills team strong good role years".split(" "));
const contentWords = (text: string) => (text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((item) => !EVERYDAY.has(item));

/**
 * A duty copied from the advertisement and told as the person's own history: three meaningful words in a row that the advertisement has and
 * the profile mostly does not. Only sentences that say what the person did are read.
 */
function borrowedDuty(profile: string, advert: Advert, text: string): string | null {
  const threes = (words: string[]) => words.slice(2).map((_, i) => words.slice(i, i + 3));
  const asked = new Set(splitSentences(advert.text.replace(/\n+/g, ". ")).flatMap((line) => threes(contentWords(line)).map((item) => item.join(" "))));
  if (!asked.size) return null;
  // The employer and the role may be named: that is what the letter is about.
  const named = new Set(contentWords(advert.job));
  const wanted = new Set(contentWords(advert.text).filter((item) => !named.has(item)));
  const own = contentWords(profile);
  const known = (item: string) => own.some((other) => other === item || sameStem(other, item));
  for (const sentence of splitSentences(text)) {
    if (!new RegExp(`\\bI(?:['’]ve| have| also| currently| previously| regularly)* (?:${DID}|manage|lead|run|support|provide|deliver|maintain|own)\\b`).test(sentence) || ABOUT_THE_JOB.test(sentence) || NOT_A_CLAIM.test(sentence)) continue;
    const words = contentWords(sentence);
    const found = threes(words).find((item) => asked.has(item.join(" ")) && item.filter((part) => !known(part)).length >= 2);
    if (found) return found.join(" ");
    // "designing wall graphics, labels": words in a row that only the advertisement has.
    const theirs = (item: string | undefined) => Boolean(item) && wanted.has(item!) && !known(item!);
    const at = words.findIndex((item, i) => theirs(item) && theirs(words[i + 1]));
    if (at >= 0) return `${words[at]} ${words[at + 1]}`;
  }
  return null;
}

/** The start of a clause that adds detail to a fact: "This included ...", ", ensuring ...", ", working closely with ...". */
const PADDING = /\b(?:this|that|these|which|it|my role|my work)(?: \w+)? (?:also )?(?:includ(?:ed|es)|requir(?:ed|es)|involv(?:ed|es)|meant|demonstrat(?:ed|es)|shows|reflects)\b|, (?:while )?(?:ensuring|working|managing|overseeing|coordinating|collaborating|improving|leading|supporting|handling|delivering|maintaining)\b/i;
/** Detail of that kind that the profile does not give, whatever the advertisement asks for. Returns the clause. */
function padding(profile: string, text: string): string | null {
  const own = contentWords(profile);
  for (const sentence of splitSentences(text)) {
    const at = sentence.search(PADDING);
    if (at < 0 || sentence.search(NOT_A_CLAIM) >= 0 || /\badmir\w+/i.test(sentence) || /\b(?:you|your|role|position|team needs)\b/i.test(sentence.slice(at))) continue;
    const clause = sentence.slice(at);
    const words = contentWords(clause.replace(PADDING, (start) => start.replace(/^[^,].*/, "")));
    const strange = words.filter((item) => !own.some((other) => other === item || sameStem(other, item)));
    if (strange.length >= 2 && strange.length * 2 >= words.length) return clause.replace(/^, /, "").replace(/[.]$/, "");
  }
  return null;
}

export type BlockProblem = { blockId: string; text: string; problem: string };

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Checks one rewritten block. `context` is text whose names may be mentioned but which proves nothing about the person,
 * such as the job advertisement: naming the employer is fine, taking its figures is not.
 */
const ENGLISH = /\b(?:the|and|of|for|with|to|by|from|on|during|across|into|in)\b/i;
const FOREIGN = /(?<!\p{L})(?:der|die|das|und|mit|für|el|la|los|las|de|del|para|con|por|les|des|du|et|pour|avec|di|della|il|per|na|em|dos|w|z|dla|och|för)(?!\p{L})/iu;
/** Whether most of a line under a job is told nowhere in that job. The first word is left out, because another verb for the same work is fine, and so is a translation. Names have their own check. */
export function untold(facts: FactSnapshot, ownId: string, block: TextBlock): boolean {
  const job = facts.experience.find((item) => item.id === ownId);
  const source = [sourceText(facts, ownId), job ? `${job.role} ${job.company}` : facts.projects.find((item) => item.id === ownId)?.name ?? "", ...block.sourceIds.filter((id) => /^m\d/.test(id)).map((id) => sourceText(facts, id))].join("\n");
  if (!ENGLISH.test(block.text) || FOREIGN.test(block.text) !== FOREIGN.test(source)) return false;
  const stem = (word: string) => word.slice(0, 5);
  const known = new Set(contentWords(source).map(stem));
  const words = [...new Set(contentWords(block.text.replace(/^\W*[\p{L}-]+/u, "").replace(/(?<=\s)\p{Lu}[\p{L}\p{N}.+#-]*/gu, " ")).map(stem))];
  return words.length >= 4 && words.filter((word) => known.has(word)).length < words.length * 0.4;
}

export function checkBlock(block: TextBlock, facts: FactSnapshot, context: string | Advert = ""): BlockProblem | null {
  if (block.origin === "verbatim") return null;
  const valid = new Set(allSourceIds(facts));
  const ids = block.sourceIds.filter((id) => valid.has(id));
  const fail = (problem: string) => ({ blockId: block.id, text: block.text, problem });
  if (!ids.length && context === "") return fail("It does not say which profile facts it is based on.");
  const source = ids.map((id) => sourceText(facts, id)).join("\n");
  if (context === "" && uncertainApproval(block, facts)) return fail("I could not confirm this approval action from the cited profile wording.");
  if (context === "" && uncertainLanguageRoles(block, facts)) return fail("I could not confirm which language belongs to each part from the cited profile wording.");
  if (uncertainAgency(block, facts, context === "")) return fail("I could not confirm who performed this action from the cited profile wording.");
  const claims = context === "" ? [block.text] : personalClaims(block.text);
  for (const claim of claims) {
    const detail = uncertainSpecificity({ ...block, text: claim }, facts);
    if (detail) return fail(`I could not confirm the detail "${detail}" in the cited profile wording.`);
  }
  // "Ward 4B" in the advertisement is the name of a place, not a figure about the person.
  const codes = context === "" ? [] : `${advertOf(context).text}\n${advertOf(context).job}`.match(/\b(?:Ward|Unit|Site|Building|Block|Campus|Floor|Room|Ref(?:erence)?|Position|Job|Stage)(?: No\.?| number)? [A-Z]{0,4}[-\/]?\d+[A-Z]?\b/g) ?? [];
  let figureText = codes.reduce((text, code) => text.replaceAll(code, " "), block.text);
  // A source-tied fortnight is the same cadence as every two weeks, not a newly invented quantity.
  if (context === "" && /\b(?:fortnightly|every fortnight|each fortnight|per fortnight|a fortnight)\b/i.test(source) && !uncertainSpecificity(block, facts)) {
    figureText = figureText.replace(/\bevery (?:two|2) weeks\b/gi, "fortnightly");
  }
  const figuresFound = inventedFigures(source, figureText);
  if (figuresFound.length) return fail(`These figures are not in the facts it cites: ${figuresFound.join(", ")}.`);
  const purpose = context === "" ? inventedPurpose(source, block.text) : [];
  if (purpose.length) return fail(`The profile does not say this was done "${purpose[0].clause}...". Leave the purpose out.`);
  // Names may come from anywhere in the profile, because a letter sentence can mention a skill and a project together.
  const profile = [facts.name, ...allSourceIds(facts).map((id) => sourceText(facts, id))].join("\n");
  // A letter also says what the team or the role does, so there only sentences about the person count.
  const charge = context === "" ? inventedAuthority(source, block.text) : splitSentences(block.text).filter((sentence) => FIRST_PERSON.test(sentence) && !ABOUT_THE_JOB.test(sentence) && !NOT_A_CLAIM.test(sentence)).flatMap((sentence) => inventedAuthority(profile, sentence));
  if (charge.length) return fail(`The facts do not say the person was in charge ("${charge[0]}"). Use the profile's own verb.`);
  // "Created Plotter Club" under another project gives the reader the wrong story.
  const owner = /^(p\d+)\./.exec(block.id)?.[1];
  const other = context === "" && owner ? facts.projects.find((item) => item.id !== owner && item.name.length > 3 && block.text.toLowerCase().includes(item.name.toLowerCase()) && !sourceText(facts, owner).toLowerCase().includes(item.name.toLowerCase())) : undefined;
  if (other) return fail(`This is about ${other.name}, which has its own place. Describe each project only under its own name.`);
  // The same without the name: a line that tells another entry's facts and not its own.
  const ownId = context === "" ? /^([ep]\d+)\./.exec(block.id)?.[1] : undefined;
  if (ownId) {
    const told = new Set(contentWords(block.text));
    const shared = (text: string) => Math.max(0, ...text.split(/\n+|(?<=[.!?;])\s+/).map((line) => new Set(contentWords(line).filter((item) => told.has(item))).size));
    const own = shared(sourceText(facts, ownId));
    const from = [...facts.experience, ...facts.projects].find((item) => item.id !== ownId && shared(item.source) >= 4 && shared(item.source) > own * 2);
    if (from) return fail(`This comes from ${"name" in from ? from.name : `${from.role}, ${from.company}`}. Tell it there, and tell here only what this one says.`);
  }
  // "Provided palliative care on the ward" because palliative care is among the skills: the job itself never says so.
  if (ownId && untold(facts, ownId, block)) return fail("This job or project does not say so. Tell only what its own lines say. A skill from the skills list is not proof that it was used here.");
  // "22 depots" at a company based in Melbourne are not "22 Melbourne depots".
  const work = context === "" ? facts.experience.find((item) => block.id.startsWith(`${item.id}.`)) : undefined;
  const place = work?.location.split(/[,/()]/).map((item) => item.trim()).find((item) => item.length > 3 && !/^(?:remote|hybrid|on.?site|various|nationwide)$/i.test(item) && new RegExp(`(?<=\\s)${escaped(item)}(?![\\p{L}\\p{N}-])`, "u").test(block.text) && ![work.source, work.company, work.role].join(" ").toLowerCase().includes(item.toLowerCase()));
  if (place) return fail(`The profile gives ${place} only as where the job was. Leave it out of this line.`);
  // The page prints the employer and the dates beside the job already.
  const years = work && block.text.match(/\b(?:from|between) (?:\p{L}+ )?(?:19|20)\d\d (?:to|and|until) (?:(?:\p{L}+ )?(?:19|20)\d\d|present|now)\b/iu)?.[0];
  if (years && !work.source.toLowerCase().includes(years.toLowerCase())) return fail(`The dates are printed beside the job. Leave out "${years}".`);
  if (work && work.company.length > 3 && block.text.includes(work.company) && !work.source.includes(work.company)) return fail(`The employer is printed beside the job. Leave out "${work.company}".`);
  const advert = advertOf(context);
  const names = [...new Set([...inventedNames([profile, advert.text, advert.job].join("\n"), block.text), ...inventedQualifications([profile, advert.text, advert.job].join("\n"), block.text)])];
  if (names.length) return fail(`These are not in the profile: ${names.join(", ")}.`);
  const borrowed = context === "" ? [] : borrowedFromAdvert(profile, advert, block.text);
  if (borrowed.length) return fail(`Only the advertisement mentions these, so the letter must not claim them: ${borrowed.join(", ")}.`);
  const extra = context === "" ? null : padding(profile, block.text);
  if (extra) return fail(`The profile does not say "${extra}". Leave that detail out, or use one the profile has.`);
  const duty = context === "" ? null : borrowedDuty(profile, advert, block.text);
  if (duty) return fail(`Only the advertisement mentions this duty ("${duty}"), so the letter must not say the person did it. Say it is what the job needs, or leave it out.`);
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
  let removedSummary = false;
  let removedLines = 0;
  let trimmed = 0; // Letter paragraphs that lost wording with nothing put in its place.
  if (next.summary && bad.has(next.summary.id)) {
    const sources = next.summary.sourceIds.flatMap((id) => {
      const entry = [...facts.experience, ...facts.projects].find((item) => item.id === id);
      return entry ? splitBullets(entry.source).map((text) => ({ text, id })) : [];
    });
    const ranked = sources.map((item) => ({ ...item, score: distinctOverlap(item.text, next.summary!.text) })).filter((item) => item.score >= 2).sort((a, b) => b.score - a.score);
    // Do not choose between equally plausible, different source sentences on the person's behalf.
    const closest = ranked[0] && (!ranked[1] || ranked[0].score > ranked[1].score || ranked[0].text === ranked[1].text) ? ranked[0] : null;
    next.summary = oldPasses(next.summary.id) ?? (facts.summary ? { id: "s", text: facts.summary, sourceIds: ["summary"], origin: "verbatim" } : closest ? { id: "s", text: closest.text, sourceIds: [closest.id], origin: "verbatim" } : null);
    if (next.summary) restored += 1;
    else removedSummary = true;
  }
  for (const group of [next.experience, next.projects]) {
    for (const item of group) {
      if (!item.bullets.some((block) => bad.has(block.id))) continue;
      const originals = splitBullets(facts.experience.find((entry) => entry.id === item.factId)?.source ?? facts.projects.find((entry) => entry.id === item.factId)?.source ?? "");
      // A line that stays already tells one of the originals.
      const used = new Set(item.bullets.filter((block) => !bad.has(block.id)).flatMap((block) => { const told = [...originals].sort(closestTo(block.text, originals))[0]; return told && sharedTerms(told, block.text) >= 2 ? [told] : originals.filter((text) => text === block.text); }));
      item.bullets = item.bullets.flatMap((block) => {
        if (!bad.has(block.id)) return [block];
        const before = oldPasses(block.id);
        if (before) { restored += 1; return [before]; }
        // Every candidate is an unused original from this same job or project, so retain a fact even if it is not a close wording match.
        const closest = originals.filter((text) => !used.has(text)).sort(closestTo(block.text, originals))[0];
        if (!closest) { removedLines += 1; return []; }
        used.add(closest);
        restored += 1;
        return [{ id: block.id, text: closest, sourceIds: [item.factId], origin: "verbatim" as const }];
      });
    }
  }
  if (next.letter) {
    next.letter.paragraphs = next.letter.paragraphs.flatMap((block) => {
      if (!bad.has(block.id)) return [block];
      const passes = (text: string) => !checkBlock({ ...block, text }, facts, contextFor(content, context));
      // "I art directed a cookbook, which required ..." keeps its first half.
      const sentences = splitSentences(block.text).flatMap(splitLetterClauses);
      let cut = false;
      const kept = sentences.flatMap((sentence) => {
        if (passes(sentence)) return [sentence];
        if (uncertainAgency({ ...block, text: sentence }, facts, false) || personalClaims(sentence).some((claim) => uncertainSpecificity({ ...block, text: claim }, facts))) {
          const replacement = sourceReplacement(block, facts, sentence);
          if (replacement && passes(replacement)) { restored += 1; return [replacement]; }
          removedLines += 1;
          return [];
        }
        const at = sentence.search(PADDING);
        const start = at > 25 ? `${sentence.slice(0, at).replace(/[\s,;]+$/, "")}.` : "";
        cut = true;
        return start && passes(start) ? [start] : [];
      });
      if (cut) trimmed += 1;
      return kept.length ? [{ ...block, text: kept.join(" ") }] : [];
    });
  }
  const notes: string[] = [];
  if (restored) notes.push(`${restored === 1 ? "One line was" : `${restored} lines were`} replaced with earlier or profile wording because I could not confirm a detail in the rewrite from your profile.`);
  if (removedSummary) notes.push("I left out the summary because I could not confirm its details or find matching wording in your profile.");
  if (removedLines) notes.push(`${removedLines === 1 ? "One line was" : `${removedLines} lines were`} left out because I could not find original wording to restore.`);
  if (trimmed) notes.push(`Wording was cut from ${trimmed === 1 ? "one letter paragraph" : `${trimmed} letter paragraphs`} because I could not confirm it from your profile.`);
  return { content: next, notes };
}

const COMMON = new Set("a an and are as at be by for from had has have in into is it its of on or our that the their them they this to was were which who will with".split(" "));

/** The distinct words that carry a line's facts, short ones such as "API" and figures included, with plain endings removed. */
function terms(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#]*/gu) ?? []).filter((word) => word.length > 1 && !COMMON.has(word)).map((word) => word.replace(/(?<=.{4})(?:ing|ed|es|s)$/, "")));
}

const sharedTerms = (a: string, b: string) => { const words = terms(a); return [...terms(b)].filter((word) => words.has(word)).length; };

/** Sorts originals by closeness to `line`. A word found in few originals counts for more; a tie goes to the more focused original. */
function closestTo(line: string, originals: string[]) {
  const all = originals.map(terms);
  const wanted = [...terms(line)];
  const score = (text: string) => {
    const words = terms(text);
    const weight = wanted.filter((word) => words.has(word)).reduce((total, word) => total + 1 / all.filter((other) => other.has(word)).length, 0);
    return weight + weight / (words.size + 1) / 100;
  };
  return (a: string, b: string) => score(b) - score(a);
}

const longWords = (text: string) => new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((word) => !COMMON.has(word)));

function distinctOverlap(a: string, b: string): number {
  const first = longWords(a);
  return [...longWords(b)].filter((word) => first.has(word)).length;
}

/** Pick source wording only when the correspondence is clear: three shared words, or two that are most of the sentence. A sole cited sentence is not enough on its own. */
export function sourceReplacement(block: TextBlock, facts: FactSnapshot, text: string, allowSingle = false): string {
  const candidates = block.sourceIds.flatMap((id) => {
    const entry = [...facts.experience, ...facts.projects].find((item) => item.id === id);
    const source = entry?.source ?? (id === "summary" || /^m\d+$/.test(id) ? sourceText(facts, id) : "");
    return source ? splitBullets(source).flatMap((line) => splitSentences(line)).map((line) => line.trim()).filter(Boolean) : [];
  });
  const unique = [...new Set(candidates)];
  // Naming the employer or project is context, so it does not count against the match.
  const names = longWords(block.sourceIds.map((id) => facts.experience.find((item) => item.id === id)?.company ?? facts.projects.find((item) => item.id === id)?.name ?? "").join(" "));
  const claimed = [...longWords(text)].filter((word) => !names.has(word)).length;
  const ranked = unique.map((item) => ({ text: item, score: distinctOverlap(item, text) })).filter((item) => item.score >= 3 || (item.score === 2 && item.score * 2 > claimed)).sort((a, b) => b.score - a.score);
  const chosen = ranked[0] && (!ranked[1] || ranked[0].score > ranked[1].score) ? ranked[0].text : allowSingle && unique.length === 1 ? unique[0] : "";
  if (!chosen) return "";
  const verb = /^(?:Reported|Prepared|Collected|Mapped|Wrote|Built|Created|Designed|Developed|Implemented|Maintained|Managed|Led|Ran|Trained|Supported|Handled|Helped|Assisted|Delivered|Organised|Organized|Coordinated|Oversaw|Drove|Taught|Worked|Report|Manage|Lead|Run|Work)\b(?!\s+by\b)/.test(chosen);
  return verb ? `I ${chosen[0].toLowerCase()}${chosen.slice(1)}` : chosen;
}
