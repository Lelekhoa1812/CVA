// Motivation vs Logic:
// Motivation: form answers the model drafts for an employer were used when the model was confident, and the only fact check (Jev) is off by default and
// returns nothing when it fails. So an invented certification or year could be sent in hands-off mode with nobody reading it.
// Logic: an answer is used only when (1) code guards find no figure or certification that the CV facts and job text do not contain, (2) a second model
// call, with the CV facts as data, positively says it is supported or makes no factual claim about the candidate, and (3) Jev, when it is on, does not
// veto it. Any failure (no reply, malformed reply, a missing verdict, a timeout) drops the answer so the applicant writes it.
import { generateJsonSafe } from "@/lib/ai";
import { findUnbackedAnswers } from "@/lib/jev/profile-decisions";
import type { RedactionContext } from "@/lib/jev/redact";
import { dataBlock } from "@/lib/prompt-data";
import { inventedFigures } from "@/lib/resume/grounding";

export type JsonGenerate = (prompt: string, signal?: AbortSignal) => Promise<unknown>;
export type CheckEntry = { id: string; question: string; answer: string };
export type CheckOptions = { cvFacts: string; jobText?: string; redaction?: RedactionContext; signal?: AbortSignal; generate?: JsonGenerate };

const MAX_CHECKED = 14;
export const defaultGenerate: JsonGenerate =(prompt, signal) => generateJsonSafe("easy", prompt, 1, signal);

// A certification word, and the stem it is matched on (so "certified" and "certification" both need a CV that says "certif").
const CERTIFICATION = /\b(certif(?:ied|ication|icate|y|ies)|licen[cs]ed?|accredit(?:ed|ation)|chartered)\b/i;
const NAME_WORDS = /\b[A-Z][A-Za-z0-9+#.-]*[A-Za-z0-9+#]\b|\b[A-Z]{2,}\b/g;
const PLAIN_WORDS = new Set(["yes", "no", "i", "i'm", "im", "the", "a", "an", "my", "have", "hold", "currently", "certified", "certification", "certificate", "licence", "license", "licensed", "accredited", "chartered"]);

/** Guard for one answer: a figure, or a certification and the names in its sentence, that the CV facts and job text do not contain. */
function invented(answer: string, cvFacts: string, jobText: string) {
  if (inventedFigures(`${cvFacts}\n${jobText}`, answer).length) return true;
  const cv = cvFacts.toLowerCase();
  return answer.split(/(?<=[.!?;])\s+/).some((sentence) => {
    const cert = sentence.match(CERTIFICATION);
    if (!cert) return false;
    if (!cv.includes(cert[1].toLowerCase().slice(0, 6))) return true;
    // Names in a certification sentence (for example "AWS" or "Solutions Architect") must be in the CV itself: a job posting listing them is not proof.
    const names = (sentence.match(NAME_WORDS) || []).filter((name) => !PLAIN_WORDS.has(name.toLowerCase()));
    return names.some((name) => !cv.includes(name.toLowerCase()));
  });
}

function checkPrompt(entries: CheckEntry[], cvFacts: string, jobText: string) {
  const answers = entries.map((entry, index) => `[${index + 1}] Question: ${entry.question.replace(/\s+/g, " ").slice(0, 200)} | Answer: ${entry.answer.replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
  return `You check answers that a job applicant's form will send to an employer. Use only the CV facts as evidence. The job posting is not evidence of what the applicant has done.

For each numbered answer, give one verdict:
- "supported": the answer states a fact about the applicant (experience, years, skills, tools, qualifications, certifications, education, employers, results, figures, availability or status) and the CV facts state it or it follows directly from them.
- "no_claim": the answer states no fact about the applicant: only interest, motivation or an opinion about the job.
- "not_supported": the answer states a fact about the applicant that the CV facts do not contain, or that contradicts them.
- "unsure": you cannot tell from the CV facts.

Return only JSON in this form: {"checks":[{"n":1,"verdict":"supported"}]}, with one entry for every numbered answer.

${dataBlock("CV facts", cvFacts, 8_000)}

${dataBlock("Job posting", jobText, 3_000)}

${dataBlock("Drafted answers", answers, 6_000)}`;
}

function verdictsFrom(reply: unknown) {
  const checks = (reply as { checks?: unknown } | null)?.checks;
  const verdicts = new Map<number, string>();
  if (!Array.isArray(checks)) return verdicts;
  for (const check of checks as Array<{ n?: unknown; verdict?: unknown }>) {
    if (typeof check?.verdict === "string") verdicts.set(Number(check.n), check.verdict);
  }
  return verdicts;
}

/**
 * Ids of the answers that may be used. Everything else is dropped, so the applicant answers it. Nothing is ever filled in here.
 * The check runs only on answers that pass the code guards, and the Jev veto (when Jev is on) runs last.
 */
export async function backedAnswerIds(entries: CheckEntry[], options: CheckOptions): Promise<Set<string>> {
  const backed = new Set<string>();
  const cvFacts = options.cvFacts.trim();
  const jobText = options.jobText || "";
  const passing = entries.filter((entry) => entry.answer.trim() && !invented(entry.answer, cvFacts, jobText)).slice(0, MAX_CHECKED);
  if (!cvFacts || !passing.length) return backed;

  const reply = await (options.generate ?? defaultGenerate)(checkPrompt(passing, cvFacts, jobText), options.signal).catch(() => null);
  const verdicts = verdictsFrom(reply);
  const modelBacked = passing.filter((_, index) => {
    const verdict = verdicts.get(index + 1);
    return verdict === "supported" || verdict === "no_claim";
  });
  if (!modelBacked.length) return backed;

  const vetoed = await findUnbackedAnswers(modelBacked, cvFacts, { redaction: options.redaction, signal: options.signal }).catch(() => new Set<string>());
  for (const entry of modelBacked) if (!vetoed.has(entry.id)) backed.add(entry.id);
  return backed;
}
