// Answers for required fields that only appear once the form is open, so the applicant was never asked about them.
// Known facts come from the applicant's saved answers. A written answer is used only in submit mode, only when the model
// is sure of it, only when the CV facts back it (answer-check.ts), and never for a personal declaration or a sensitive fact. Everything else is left for the applicant.
import { findPersonalDeclarations } from "@/lib/jev/decisions";
import { redactionContextFromProfile } from "@/lib/jev/redact";
import type { Profile } from "@/lib/models/User";
import type { OpenField } from "./agent";
import { backedAnswerIds, defaultGenerate, type JsonGenerate } from "./answer-check";
import { buildCandidateSummary, candidateContact } from "./candidate";
import { buildAnswersPrompt } from "./prepare";
import { answerDeterministically, buildQuestion, finalizeGeneratedAnswer, isPersonalDeclarationQuestion, isSensitiveCategory, type ApplicantPreferences, type FormQuestionType, type MemoryEntry } from "./questions";

export const MIN_OPEN_ANSWER_CONFIDENCE = 0.75;

type Job = { title: string; company: string; location: string; url: string; applyUrl: string; descriptionText: string };
export type OpenAnswer = { label: string; value: string; source: "saved" | "written" | "default" };
type OpenArgs = { fields: OpenField[]; profile: Partial<Profile>; preferences: ApplicantPreferences; memory: MemoryEntry[]; job: Job };

/**
 * Written answers are allowed in submit mode, whatever the hands-off setting. In check mode nothing is written: the form is only
 * filled from the applicant's own answers and checked.
 */
export function mayWriteOpenAnswers(mode: string) {
  return mode === "submit";
}

/** The questions and the applicant's own answers to them. Saved answers include sensitive ones, because the applicant gave them. */
function splitKnown(args: OpenArgs) {
  const contact = candidateContact(args.profile, args.preferences);
  const known: OpenAnswer[] = [];
  const open = args.fields.filter((field) => field.type !== "file").map((field, index) => buildQuestion({
    id: `open${index + 1}`, fieldName: field.label, label: field.label, required: true,
    type: (field.options.length ? "select" : field.type === "textarea" ? "textarea" : field.type === "checkbox" ? "boolean" : "text") as FormQuestionType,
    options: field.options.map((label) => ({ label, value: label })),
  })).filter((question) => {
    const saved = answerDeterministically({ question, profile: contact, preferences: args.preferences, memory: args.memory, company: args.job.company });
    if (saved?.value && !saved.needsInput) known.push({ label: question.label, value: saved.value, source: saved.source === "default" ? "default" : "saved" });
    return !(saved?.value && !saved.needsInput) && !isSensitiveCategory(question.category) && !isPersonalDeclarationQuestion(question.label) && question.type !== "boolean";
  });
  return { known, open };
}

/**
 * The applicant's own saved answers to questions the page had already picked. Only what the applicant saved counts: a default, or anything a
 * model drafted, is left out. Nothing here is written by a model.
 */
export async function savedOpenAnswers(args: OpenArgs): Promise<OpenAnswer[]> {
  return splitKnown(args).known.filter((answer) => answer.source === "saved");
}

export async function answerOpenFields(args: OpenArgs & { mayWrite: boolean; signal?: AbortSignal; generate?: JsonGenerate }): Promise<OpenAnswer[]> {
  const { known, open: initial } = splitKnown(args);
  let open = initial;
  if (!args.mayWrite || !open.length) return known;
  const screened = await findPersonalDeclarations(open.map((question) => ({ id: question.id, label: question.label, options: question.options.map((option) => option.label) })), { signal: args.signal });
  const declared = new Set<string>(screened.ids);
  open = open.filter((question) => !declared.has(question.id));
  if (!open.length) return known;

  const candidate = buildCandidateSummary(args.profile);
  const generate = args.generate ?? defaultGenerate;
  const reply = (await generate(buildAnswersPrompt({ candidate, preferences: args.preferences, job: args.job, description: args.job.descriptionText, questions: open }), args.signal).catch(() => null)) as { answers?: Array<{ id?: unknown; value?: unknown; confidence?: unknown }> } | null;
  const written = open.flatMap((question, index) => {
    const entry = reply?.answers?.find((answer) => answer?.id === `q${index + 1}`);
    // A missing confidence is not confidence.
    if (typeof entry?.value !== "string" || typeof entry.confidence !== "number" || entry.confidence < MIN_OPEN_ANSWER_CONFIDENCE) return [];
    const answer = finalizeGeneratedAnswer(question, entry.value, entry.confidence);
    return answer.value.trim() && !answer.needsInput ? [{ id: question.id, question: question.label, answer: answer.value }] : [];
  });
  // Escalate-only in spirit: anything the check does not positively back is dropped, so the applicant answers that question.
  const backed = await backedAnswerIds(written, { cvFacts: candidate, jobText: args.job.descriptionText, redaction: redactionContextFromProfile(args.profile), signal: args.signal, generate: args.generate });
  return [...known, ...written.filter((entry) => backed.has(entry.id)).map((entry) => ({ label: entry.question, value: entry.answer, source: "written" as const }))];
}
