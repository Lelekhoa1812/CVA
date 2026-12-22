// Answers for required fields that only appear once the form is open, so the applicant was never asked about them.
// Known facts come from the applicant's saved answers. A written answer is used only when the applicant chose hands-off approval, only when the model
// is sure of it, and never for a personal declaration or a sensitive fact. Everything else is left for the applicant.
import { generateJsonSafe } from "@/lib/ai";
import { findPersonalDeclarations } from "@/lib/jev/decisions";
import { findUnbackedAnswers } from "@/lib/jev/profile-decisions";
import { redactionContextFromProfile } from "@/lib/jev/redact";
import type { Profile } from "@/lib/models/User";
import type { OpenField } from "./agent";
import { buildCandidateSummary, candidateContact } from "./candidate";
import { buildAnswersPrompt } from "./prepare";
import { answerDeterministically, buildQuestion, finalizeGeneratedAnswer, isPersonalDeclarationQuestion, isSensitiveCategory, type ApplicantPreferences, type FormQuestionType, type MemoryEntry } from "./questions";

export const MIN_OPEN_ANSWER_CONFIDENCE = 0.75;

type Job = { title: string; company: string; location: string; url: string; applyUrl: string; descriptionText: string };
export type OpenAnswer = { label: string; value: string; source: "saved" | "written" | "default" };

export async function answerOpenFields(args: { fields: OpenField[]; profile: Partial<Profile>; preferences: ApplicantPreferences; memory: MemoryEntry[]; job: Job; mayWrite: boolean; signal?: AbortSignal }): Promise<OpenAnswer[]> {
  const contact = candidateContact(args.profile, args.preferences);
  const known: OpenAnswer[] = [];
  let open = args.fields.filter((field) => field.type !== "file").map((field, index) => buildQuestion({
    id: `open${index + 1}`, fieldName: field.label, label: field.label, required: true,
    type: (field.options.length ? "select" : field.type === "textarea" ? "textarea" : field.type === "checkbox" ? "boolean" : "text") as FormQuestionType,
    options: field.options.map((label) => ({ label, value: label })),
  }));
  open = open.filter((question) => {
    const saved = answerDeterministically({ question, profile: contact, preferences: args.preferences, memory: args.memory, company: args.job.company });
    if (saved?.value && !saved.needsInput) known.push({ label: question.label, value: saved.value, source: saved.source === "default" ? "default" : "saved" });
    return !(saved?.value && !saved.needsInput) && !isSensitiveCategory(question.category) && !isPersonalDeclarationQuestion(question.label) && question.type !== "boolean";
  });
  if (!args.mayWrite || !open.length) return known;
  const screened = await findPersonalDeclarations(open.map((question) => ({ id: question.id, label: question.label, options: question.options.map((option) => option.label) })), { signal: args.signal });
  const declared = new Set<string>(screened.ids);
  open = open.filter((question) => !declared.has(question.id));
  if (!open.length) return known;

  const candidate = buildCandidateSummary(args.profile);
  const reply = (await generateJsonSafe("easy", buildAnswersPrompt({ candidate, preferences: args.preferences, job: args.job, description: args.job.descriptionText, questions: open }), 1, args.signal).catch(() => null)) as { answers?: Array<{ id?: unknown; value?: unknown; confidence?: unknown }> } | null;
  const written = open.flatMap((question, index) => {
    const entry = reply?.answers?.find((answer) => answer?.id === `q${index + 1}`);
    // A missing confidence is not confidence.
    if (typeof entry?.value !== "string" || typeof entry.confidence !== "number" || entry.confidence < MIN_OPEN_ANSWER_CONFIDENCE) return [];
    const answer = finalizeGeneratedAnswer(question, entry.value, entry.confidence);
    return answer.value.trim() && !answer.needsInput ? [{ id: question.id, question: question.label, answer: answer.value }] : [];
  });
  const unbacked = written.length ? await findUnbackedAnswers(written, candidate, { redaction: redactionContextFromProfile(args.profile), signal: args.signal }) : new Set<string>();
  return [...known, ...written.filter((entry) => !unbacked.has(entry.id)).map((entry) => ({ label: entry.question, value: entry.answer, source: "written" as const }))];
}
