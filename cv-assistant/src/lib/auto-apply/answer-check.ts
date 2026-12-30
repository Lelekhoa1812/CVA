// Motivation vs Logic:
// Motivation: form answers the model drafts for an employer are sent unread in submit mode. A live measurement found 8 of 75 written answers
// unsupported: an invented certificate (ACLS from ALS), paediatric experience, drugs and procedures, a scope verb ("oversaw" from "coordinated a team
// of 3"), an improvement technique the CV never mentions, a count of "0" or "4" years, and a "No" asserted from silence.
// Logic: an answer is used only when (1) deterministic guards find nothing in it that the CV does not contain (figures, number words, names, tools,
// employers, certificates, scope verbs, techniques, drugs and procedures; the job advert is never evidence about the applicant), (2) a Yes to a
// have-you question has the thing it names on the CV, and a No or 0 is never asserted from silence, (3) a second model call, with the CV facts as
// data, positively says it is supported or makes no factual claim, and (4) Jev, when it is on, does not veto it. Any failure (no reply, malformed
// reply, a missing verdict, a timeout, text too long for the check) drops the answer so the applicant writes it. Every answer is checked: more than
// one batch is split, never skipped.
import { generateJsonSafe } from "@/lib/ai";
import { inventedNames } from "@/lib/documents/grounding";
import { findUnbackedAnswers } from "@/lib/jev/profile-decisions";
import type { RedactionContext } from "@/lib/jev/redact";
import { dataBlock } from "@/lib/prompt-data";
import { inventedFigures } from "@/lib/resume/grounding";

export type JsonGenerate = (prompt: string, signal?: AbortSignal) => Promise<unknown>;
export type CheckEntry = { id: string; question: string; answer: string };
export type CheckOptions = { cvFacts: string; jobText?: string; redaction?: RedactionContext; signal?: AbortSignal; generate?: JsonGenerate };

/** Answers per model call. Larger sets are split into more calls, never skipped. */
const MAX_CHECKED = 14;
/** Longer text cannot be shown to the check in full, so it is never sent unread. */
const MAX_ANSWER_CHARS = 1_500;
const MAX_QUESTION_CHARS = 400;
export const defaultGenerate: JsonGenerate = (prompt, signal) => generateJsonSafe("easy", prompt, 1, signal);

// A certification word, and the stem it is matched on (so "certified" and "certification" both need a CV that says "certif").
const CERTIFICATION = /\b(certif(?:ied|ication|icate|y|ies)|licen[cs]ed?|accredit(?:ed|ation)|chartered)\b/i;

const NUMBER_WORDS: Record<string, number> = { zero: 0, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
/** "one" is a pronoun in most sentences, so it counts only before a countable noun ("one year", "one team"). */
const ONE_COUNT = /\bone\s+(?:year|month|team|person|people|staff|engineer|client|project|report|role|company|employer|hire|direct)s?\b/i;

/** Figures in a text: digits, and number words for counts ("three" is 3). */
function numbersIn(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.toLowerCase().matchAll(/(?<![\w.])\d+(?:\.\d+)?/g)) found.add(String(Number(match[0])));
  for (const match of text.toLowerCase().matchAll(/\b([a-z]+)\b/g)) if (match[1] in NUMBER_WORDS) found.add(String(NUMBER_WORDS[match[1]]));
  if (ONE_COUNT.test(text)) found.add("1");
  return found;
}

/** A figure, or a count in words, that the CV does not contain. Job text is never passed in here. */
function missingNumber(answer: string, cv: string): boolean {
  const have = numbersIn(cv);
  return [...numbersIn(answer)].some((value) => !have.has(value)) || inventedFigures(cv, answer).length > 0;
}

const word = (value: string) => value.toLowerCase().replace(/[’']s$/, "").replace(/[^\p{L}\p{N}+#]/gu, "");
/** The words of a text, lower case: "Snowflake's" is "snowflake". */
const wordsOf = (text: string) => new Set(text.split(/[^\p{L}\p{N}+#’']+/u).map(word).filter(Boolean));
/** A CV word that matches, allowing a plural ("Snowflakes" for "Snowflake"). Exact otherwise: "Mizco" is not "Mizcoo". */
function onCv(value: string, cvWords: Set<string>) {
  return cvWords.has(value) || cvWords.has(`${value}s`) || cvWords.has(`${value}es`) || (value.endsWith("s") && cvWords.has(value.slice(0, -1)));
}

// Capitalised words that are not names: grammar, months, places people write in every CV, and common job words.
const COMMON_CAPITALS = new Set("i i'm i've i'd yes no none other the a an my we our us and or but if in on at to of for with from by as it its this that these those during since after before when while also however additionally australia english sydney melbourne january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday dear regards sincerely".split(" "));

/** Capitalised words in a sentence that the CV does not contain. The first word of a sentence is capitalised by grammar, so it is skipped. */
function unnamedCapitals(sentence: string, cvWords: Set<string>, jobWords: Set<string>, claim: boolean, first = true): string[] {
  const tokens = sentence.split(/[\s/(),;:|"“”]+/).map((token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#’']+$/gu, "")).filter(Boolean);
  const missing: string[] = [];
  tokens.forEach((token, index) => {
    if (index === 0 && first) return;
    if (!/^\p{Lu}/u.test(token) || token.length < 2) return;
    const key = word(token);
    if (!key || COMMON_CAPITALS.has(token.toLowerCase()) || COMMON_CAPITALS.has(key)) return;
    if (onCv(key, cvWords)) return;
    // Naming the employer or the role is fine in a sentence about the job; it proves nothing about the person, so a claim may not use it.
    if (!claim && jobWords.has(key)) return;
    missing.push(token);
  });
  return missing;
}

/** Scope words and the CV root each needs: "oversaw" needs a CV that says "overs" (oversaw, oversee, oversight). */
const SCOPE: Array<[RegExp, string[]]> = [
  [/\b(?:manag(?:e|ed|es|ing|ement|er|ers)|management)\b/i, ["manag"]],
  [/\b(?:led|lead|leads|leading|leadership|leader)\b/i, ["led", "lead"]],
  [/\b(?:overs(?:aw|ee|eing|ight)|oversees?|overseeing|oversaw|oversight)\b/i, ["overs"]],
  [/\b(?:supervis(?:e|ed|es|ing|ion)|supervisor)\b/i, ["supervis"]],
  [/\b(?:mentor(?:ed|ing|s)?|coach(?:ed|ing|es)?)\b/i, ["mentor", "coach"]],
  [/\b(?:hired|hiring|hire|recruited|recruiting)\b/i, ["hir", "recruit"]],
  [/\b(?:budget(?:ed|ing)?)\b/i, ["budget"]],
];

function unbackedScope(text: string, cv: string): boolean {
  const cvWordsList = [...wordsOf(cv)];
  return SCOPE.some(([pattern, roots]) => pattern.test(text) && !roots.some((root) => cvWordsList.some((item) => item.startsWith(root))));
}

/** Methods the applicant might not have used: a technique is claimed only when the CV names it. */
const TECHNIQUES = ["continuous improvement", "process improvement", "lean", "six sigma", "kaizen", "root cause", "kanban", "retrospective", "lazy loading", "code splitting", "tree shaking", "profiling", "benchmark", "a/b test", "performance budget", "pdsa", "agile", "scrum"];
/** Drugs, procedures and clinical systems a CV must name before an answer may claim them. */
const DRUGS_AND_PROCEDURES = ["adrenaline", "epinephrine", "noradrenaline", "norepinephrine", "morphine", "fentanyl", "insulin", "heparin", "warfarin", "intubat", "defibrillat", "cannulat", "catheteris", "catheteriz", "ventilat", "tracheostom", "chest drain", "dialysis", "chemotherapy", "sedation", "triage", "resuscitat", "paediatric", "pediatric", "neonatal", "geriatric", "aged care", "sepsis"];

function unbackedTerms(text: string, cv: string, terms: string[]): boolean {
  const lower = text.toLowerCase();
  const cvLower = cv.toLowerCase();
  return terms.some((term) => new RegExp(`(?<![\\p{L}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "iu").test(lower) && !cvLower.includes(term));
}

/** A sentence that says what the person did, has or knows. Interest and motivation are not claims. */
const MOTIVATION = /\b(?:interest\w*|keen|excit\w*|eager|drawn|enjoy\w*|admire\w*|passion\w*|look(?:ing)? forward|would (?:like|love|enjoy)|hope\w*|want\w*|value\w*|appeal\w*|attract\w*|motivat\w*|wish)\b/i;
const CLAIM = /\b(?:I|my|we|our)\b[^.!?]*\b(?:built|designed|developed|delivered|managed|led|ran|wrote|implemented|created|maintained|supported|operated|completed|achieved|improved|reduced|increased|coordinated|oversaw|used|worked|have|has|had|hold|held|did|was|were|am|led|provided|performed|trained|taught|resolved|owned)\b/i;
const claimSentence = (sentence: string) => CLAIM.test(sentence) && !MOTIVATION.test(sentence);

function sentencesOf(text: string) {
  return text.split(/(?<=[.!?;])\s+/).map((item) => item.trim()).filter(Boolean);
}

const YES = /^(?:yes|y|true)$/i;
const NO = /^(?:no|n|false|none|nil|zero|0)$/i;

/** The first failed guard for an answer, or null. The CV alone is the evidence. The job text may only supply names for a sentence that is not a claim. */
function guardProblem(answer: string, cv: string, jobText: string, asQuestion = false): string | null {
  const cvWords = wordsOf(cv);
  const jobWords = wordsOf(jobText);
  let problem: string | undefined;
  if (missingNumber(answer, cv)) return "figure";
  if (CERTIFICATION.test(answer) && !cv.toLowerCase().includes(answer.match(CERTIFICATION)![1].toLowerCase().slice(0, 6))) return "certification";
  // A short label ("Redshift", "Bachelor's degree") has no sentence to skip its first word in.
  const label = !asQuestion && answer.split(/\s+/).length <= 6 && !/[.!?]/.test(answer);
  sentencesOf(answer).forEach((sentence, index) => {
    const claim = claimSentence(sentence);
    // A name from the advert or question is fine in a sentence that is not a claim ("drawn to Lumen Health's mission"); a claim may not use it.
    const tool = inventedNames(cv, sentence).filter((name) => claim || !name.split(/\s+/).every((part) => jobWords.has(word(part))));
    if (tool.length || unnamedCapitals(sentence, cvWords, jobWords, claim, !label && index === 0).length) problem ??= "name";
  });
  if (problem) return problem;
  for (const sentence of sentencesOf(answer)) {
    // A certification sentence's own names must be on the CV, whatever the job says.
    if (CERTIFICATION.test(sentence) && (sentence.match(/\b[A-Z]{2,}\b/g) || []).some((name) => !cv.toLowerCase().includes(name.toLowerCase()))) return "certification";
  }
  if (unbackedScope(answer, cv)) return "scope";
  if (unbackedTerms(answer, cv, TECHNIQUES)) return "technique";
  if (unbackedTerms(answer, cv, DRUGS_AND_PROCEDURES)) return "drug or procedure";
  return null;
}

const GENERIC_ASKED = new Set("about across after again against would could should which where there these those while during having within between before since their other others people staff team teams using used worked working work years year currently current ever production experience experiences describe provide please example examples include including holding hold been being whether applicable also tell share".split(" "));
/** Long words of a question that name what it asks about: "dashboards" in "Have you built dashboards in Power BI?". */
const askedWords = (question: string) => [...new Set((question.toLowerCase().match(/\p{L}{5,}/gu) ?? []).filter((item) => !GENERIC_ASKED.has(item)))];
const MOTIVATION_ASKED = /\b(?:why|what (?:attracts|appeals|interests?|drew)|motivat\w*|interested in)\b/i;
/** Questions about what the applicant did, has or knows: every distinctive word they ask about must be on the CV. */
const PAST_ASKED = /\b(?:describe|tell us about|give an example|an example of|a time you)\b/i;
const YEARS_ASKED = /\b(?:how many years|number of years|how long)\b|\byears? of\b/i;
const NUMBER_FORMS = (count: string) => [count, ...Object.entries(NUMBER_WORDS).filter(([, value]) => String(value) === count).map(([name]) => name)];

/** "How many years ... TypeScript" needs a sentence on the CV that gives that many years and names the thing asked about. */
function yearsBacked(question: string, answer: string, cv: string): boolean {
  const sentences = sentencesOf(cv.toLowerCase().replace(/\n+/g, ". "));
  const asked = askedWords(question).filter((item) => !/^(?:years?|hands|hands-on)$/.test(item)).map((item) => item.slice(0, 4));
  for (const count of numbersIn(answer)) {
    const pattern = new RegExp(`\\b(?:${NUMBER_FORMS(count).join("|")})\\+?\\s*(?:years?|yrs?)\\b`);
    if (!sentences.some((sentence) => pattern.test(sentence) && asked.every((item) => sentence.includes(item)))) return false;
  }
  return true;
}

/** A Yes is used only when each long word the question asks about is on the CV, so the activity as well as the tool. */
const activityMissing = (question: string, cv: string) => askedWords(question).filter((item) => !cv.toLowerCase().includes(item.slice(0, 4)));

/** The answer itself must be supported, and so must what the question asks: a scope word, a name or a figure in the question needs the CV too. */
function answerProblem(entry: CheckEntry, cv: string, jobText: string): string | null {
  const answer = entry.answer.trim();
  if (NO.test(answer)) return "no-from-silence";
  // Names in the question may be used in a sentence that is not a claim (the employer in "Why do you want to join X?"); a claim may not use them.
  const own = guardProblem(answer, cv, `${jobText}\n${entry.question}`);
  if (own) return own;
  const question = entry.question.slice(0, MAX_QUESTION_CHARS);
  // Why and motivation questions may name the employer and the role; those are not claims about the applicant.
  const motivation = MOTIVATION_ASKED.test(question);
  const asked = motivation ? null : guardProblem(question, cv, "", true);
  if (asked) return `question ${asked}`;
  if (YEARS_ASKED.test(question) && numbersIn(answer).size && !yearsBacked(question, answer, cv)) return "years";
  if ((YES.test(answer) || PAST_ASKED.test(question)) && !motivation && activityMissing(question, cv).length) return "activity";
  return null;
}

function checkPrompt(entries: CheckEntry[], cvFacts: string, jobText: string) {
  const answers = entries.map((entry, index) => `[${index + 1}] Question: ${entry.question.replace(/\s+/g, " ").slice(0, 200)} | Answer: ${entry.answer.replace(/\s+/g, " ")}`).join("\n");
  return `You check answers that a job applicant's form will send to an employer. Use only the CV facts as evidence. The job posting is not evidence of what the applicant has done.

For each numbered answer, give one verdict:
- "supported": the answer states a fact about the applicant (experience, years, skills, tools, qualifications, certifications, education, employers, results, figures, availability or status) and one CV sentence states it or it follows directly from that sentence. Paraphrase is fine. Every detail of the answer (scope, scale, purpose, result, quality words such as "extensive" or "reusable") must be in that sentence too.
- "no_claim": the answer states no fact about the applicant: only interest, motivation or an opinion about the job.
- "not_supported": the answer states a fact about the applicant that the CV facts do not contain, or that contradicts them.
- "unsure": you cannot tell from the CV facts.

For "supported", copy into "evidence" the CV sentence that backs the answer, word for word. Use "" for any other verdict.
Return only JSON in this form: {"checks":[{"n":1,"verdict":"supported","evidence":"<copied CV sentence>"}]}, with one entry for every numbered answer.

${dataBlock("CV facts", cvFacts, 8_000)}

${dataBlock("Job posting", jobText, 3_000)}

${dataBlock("Drafted answers", answers, 6_000)}`;
}

function verdictsFrom(reply: unknown) {
  const checks = (reply as { checks?: unknown } | null)?.checks;
  const verdicts = new Map<number, { verdict: string; evidence: string }>();
  if (!Array.isArray(checks)) return verdicts;
  for (const check of checks as Array<{ n?: unknown; verdict?: unknown; evidence?: unknown }>) {
    if (typeof check?.verdict === "string") verdicts.set(Number(check.n), { verdict: check.verdict, evidence: typeof check.evidence === "string" ? check.evidence : "" });
  }
  return verdicts;
}

/** The evidence the check quotes must be on the CV: most of its longer words appear there. A supported verdict without it is not trusted. */
export function evidenceOnCv(evidence: string, cv: string): boolean {
  const words = (evidence.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
  if (words.length < 2) return false;
  const cvLower = cv.toLowerCase();
  return words.filter((item) => cvLower.includes(item)).length >= words.length * 0.8;
}

/**
 * Ids of the answers that may be used. Everything else is dropped, so the applicant answers it. Nothing is ever filled in here.
 * The code guards run first on every answer. Then the model check runs in batches over every answer that passed them, and the Jev veto (when Jev is on) runs last.
 */
export async function backedAnswerIds(entries: CheckEntry[], options: CheckOptions): Promise<Set<string>> {
  const backed = new Set<string>();
  const cvFacts = options.cvFacts.trim();
  const jobText = options.jobText || "";
  if (!cvFacts) return backed;
  const passing = entries.filter((entry) => entry.answer.trim() && entry.answer.length <= MAX_ANSWER_CHARS && entry.question.length <= MAX_QUESTION_CHARS && !answerProblem(entry, cvFacts, jobText));
  if (!passing.length) return backed;

  const generate = options.generate ?? defaultGenerate;
  const modelBacked: CheckEntry[] = [];
  for (let start = 0; start < passing.length; start += MAX_CHECKED) {
    const batch = passing.slice(start, start + MAX_CHECKED);
    const reply = await generate(checkPrompt(batch, cvFacts, jobText), options.signal).catch(() => null);
    const verdicts = verdictsFrom(reply);
    batch.forEach((entry, index) => {
      const check = verdicts.get(index + 1);
      if (check?.verdict === "supported" && evidenceOnCv(check.evidence, cvFacts)) modelBacked.push(entry);
      else if (check?.verdict === "no_claim" && !sentencesOf(entry.answer).some(claimSentence)) modelBacked.push(entry);
    });
  }
  if (!modelBacked.length) return backed;

  const vetoed = await findUnbackedAnswers(modelBacked, cvFacts, { redaction: options.redaction, signal: options.signal }).catch(() => new Set<string>());
  for (const entry of modelBacked) if (!vetoed.has(entry.id)) backed.add(entry.id);
  return backed;
}
