// "Answer once, apply to all": the questions several applications are waiting on, grouped so one answer fills every one of them.
import { connectToDatabase } from "@/lib/db";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplyMemoryModel } from "@/lib/models/AutoApplyMemory";
import { UserModel } from "@/lib/models/User";
import { autoApproveReady } from "./approval";
import { logAutoApplyEvent } from "./persistence";
import { hashApplicationPayload } from "./prepare";
import { applyUserAnswer, buildQuestion, classifyQuestion, countMissing, findMemoryAnswer, isPersonalDeclarationQuestion, isSensitiveCategory, normalizeQuestionLabel, type ApplicantPreferences, type DraftAnswer, type FormQuestionType, type MemoryEntry, type QuestionCategory } from "./questions";
import { loadUserContext } from "./user-context";

export type OpenQuestionItem = { jobId: string; title: string; company: string; questionId: string };
export type OpenQuestionGroup = {
  key: string;
  label: string;
  category: QuestionCategory;
  type: FormQuestionType;
  required: boolean;
  /** The option labels every application offers, or empty when the forms word the choices differently (answer in words then). */
  options: string[];
  sensitive: boolean;
  note?: string;
  /** Standard personal questions are worth saving to the standing answers; one-off questions are not. */
  rememberDefault: boolean;
  /** Met on the employer's form, so only the remembered answer can carry it back there. */
  mustRemember: boolean;
  items: OpenQuestionItem[];
};

/** Categories whose question is the same whatever the employer calls it, so one answer serves every form. */
const POOLED: Partial<Record<QuestionCategory, keyof ApplicantPreferences>> = {
  work_rights: "workRights",
  sponsorship: "requiresSponsorship",
  salary: "salaryExpectation",
  notice: "noticePeriod",
  relocation: "willingToRelocate",
  workplace: "hybridOk",
  source: "howHeard",
};
const YES_NO_PREFERENCES = new Set<keyof ApplicantPreferences>(["requiresSponsorship", "willingToRelocate", "hybridOk"]);

/** A question whose wording points at one employer. "Have you applied to us before?" has a different answer each time. */
const ABOUT_THIS_EMPLOYER = /\b(us|our|we|here|this (?:company|role|position|job|team|organisation|organization|business))\b/i;

/** Whether an answer is a fact about the person that the next form is likely to ask again in the same words. */
function worthRemembering(answer: DraftAnswer) {
  if (POOLED[answer.category]) return true;
  if (answer.category !== "other" && answer.category !== "experience") return false;
  if (answer.sensitive || isPersonalDeclarationQuestion(answer.label) || answer.type === "textarea") return false;
  if (ABOUT_THIS_EMPLOYER.test(answer.label) || /\b(describe|tell us|explain|walk us through|why)\b/i.test(answer.label)) return false;
  return answer.options.length > 0 || answer.type === "boolean" || answer.type === "number" || /^(do|does|have|has|are|is|can|will|how many|how much|years)\b/i.test(answer.label.trim());
}

/** Ids of questions met on a form rather than read into the draft. */
const ON_FORM = "form:";

export function groupKeyFor(answer: Pick<DraftAnswer, "category" | "label" | "options">) {
  if (POOLED[answer.category]) return `${answer.category}:${answer.options.length ? "choice" : "text"}`;
  return `label:${normalizeQuestionLabel(answer.label)}`;
}

export function groupOpenQuestions(entries: Array<{ job: { id: string; title: string; company: string }; answers: DraftAnswer[] }>): OpenQuestionGroup[] {
  const groups = new Map<string, OpenQuestionGroup & { optionSets: string[] }>();
  for (const { job, answers } of entries) {
    for (const answer of answers) {
      if (!answer.needsInput) continue;
      const key = groupKeyFor(answer);
      const labels = answer.options.map((option) => option.label);
      const existing = groups.get(key);
      const item = { jobId: job.id, title: job.title, company: job.company, questionId: answer.questionId };
      if (!existing) {
        groups.set(key, {
          key,
          label: answer.label,
          category: answer.category,
          type: answer.type,
          required: answer.required,
          options: labels,
          optionSets: [labels.slice().sort().join("|")],
          sensitive: answer.sensitive,
          note: answer.note,
          rememberDefault: worthRemembering(answer),
          mustRemember: answer.questionId.startsWith(ON_FORM),
          items: [item],
        });
        continue;
      }
      existing.items.push(item);
      existing.required = existing.required || answer.required;
      existing.mustRemember = existing.mustRemember || answer.questionId.startsWith(ON_FORM);
      existing.optionSets.push(labels.slice().sort().join("|"));
    }
  }
  return [...groups.values()]
    .map(({ optionSets, ...group }) => ({ ...group, options: new Set(optionSets).size === 1 ? group.options : [] }))
    .sort((left, right) => right.items.length - left.items.length || left.label.localeCompare(right.label));
}

/** An applicant's declaration, a consent or a file is answered on the form itself, never from a list. */
function canBeListed(label: string) {
  const category = classifyQuestion(label);
  return !isPersonalDeclarationQuestion(label) && !["consent", "demographic", "resume", "cover_letter"].includes(category) && !/^(resume|cv|cover letter)\b/i.test(label.trim());
}

const onForm = (label: string) => buildQuestion({ id: label, fieldName: label, label, type: "text", required: true, options: [] });

/** What the agent found required on the employer's form that neither the draft nor a remembered answer covers. */
function askedOnForm(missing: string[], answers: DraftAnswer[], memory: MemoryEntry[]): DraftAnswer[] {
  const inDraft = new Set(answers.map((answer) => normalizeQuestionLabel(answer.label)));
  const asked = missing
    .filter((label) => canBeListed(label) && !inDraft.has(normalizeQuestionLabel(label)) && !findMemoryAnswer(onForm(label), memory))
    .map((label, index) => ({
      questionId: `${ON_FORM}${index}`, fieldName: label, label, type: "text" as const, category: classifyQuestion(label), required: true, options: [], value: "",
      source: "default" as const, confidence: 0, needsInput: true, sensitive: isSensitiveCategory(classifyQuestion(label)), note: "Asked on the employer's form. Start the agent again after answering.",
    }));
  // Only memory can carry these back to the form, so a one-off or employer-specific question is left to be answered on the form itself.
  return asked.filter(worthRemembering);
}

async function loadEntries(sessionId: string, userId: string) {
  await connectToDatabase();
  const jobs = await AutoApplyJobCandidateModel.find({
    sessionId,
    userId,
    $or: [{ status: "needs_input" }, { status: { $in: ["prepared", "approved"] }, "agent.status": "blocked", "agent.stop": "gap", "agent.missing.0": { $exists: true } }],
  }).select("_id title company status agent").lean();
  const drafts = await AutoApplyApplicationDraftModel.find({ userId, jobCandidateId: { $in: jobs.map((job) => job._id) } });
  const byJob = new Map(drafts.map((draft) => [draft.jobCandidateId.toString(), draft]));
  const { memory } = await loadUserContext(userId);
  return jobs.flatMap((job) => {
    const draft = byJob.get(job._id.toString());
    if (!draft) return [];
    const answers = (draft.answers || []) as unknown as DraftAnswer[];
    // Only a form that stopped for want of an answer. A refusal or a sign-in wall is not cleared by answering.
    const missing = job.agent?.status === "blocked" && job.agent.stop === "gap" ? job.agent.missing || [] : [];
    return [{ job: { id: job._id.toString(), title: job.title, company: job.company }, draft, answers, missing, asked: askedOnForm(missing, answers, memory) }];
  });
}

export async function loadOpenQuestions(args: { sessionId: string; userId: string }) {
  const entries = await loadEntries(args.sessionId, args.userId);
  return groupOpenQuestions(entries.map((entry) => ({ job: entry.job, answers: [...entry.answers.filter((answer) => answer.needsInput), ...entry.asked] })));
}

/** A blocked application whose every missing question now has a remembered answer is cleared, so the next start runs it again. */
async function clearAnsweredBlocks(userId: string, jobs: Array<{ id: string; missing: string[] }>) {
  const { memory } = await loadUserContext(userId);
  for (const job of jobs) {
    if (!job.missing.length || !job.missing.every((label) => findMemoryAnswer(onForm(label), memory))) continue;
    await AutoApplyJobCandidateModel.updateOne(
      { _id: job.id, userId, "agent.status": "blocked", "agent.stop": "gap", "agent.running": { $ne: true } },
      { $set: { "agent.status": "", "agent.reason": "", lastError: "" } },
    );
  }
}

function preferenceValue(field: keyof ApplicantPreferences, value: string) {
  if (!YES_NO_PREFERENCES.has(field)) return value;
  if (/^(yes|y|true)$/i.test(value)) return "yes";
  if (/^(no|n|false)$/i.test(value)) return "no";
  return "";
}

/** Answers one grouped question in every application that is waiting on it. Returns how many answers were filled and how many are still open. */
export async function answerOpenQuestion(args: { sessionId: string; userId: string; key: string; value: string; remember: boolean }) {
  const value = args.value.trim();
  if (!value) throw new Error("Give an answer first.");
  const entries = await loadEntries(args.sessionId, args.userId);
  const group = groupOpenQuestions(entries.map((entry) => ({ job: entry.job, answers: [...entry.answers.filter((answer) => answer.needsInput), ...entry.asked] }))).find((candidate) => candidate.key === args.key);
  if (!group) return { filled: 0, stillOpen: 0 };
  const wanted = new Map<string, Set<string>>();
  for (const item of group.items) wanted.set(item.jobId, (wanted.get(item.jobId) || new Set()).add(item.questionId));

  let filled = 0;
  let stillOpen = 0;
  const labels = new Set<string>();
  const touched: Array<{ id: string; missing: string[] }> = [];
  for (const { job, draft, answers, asked, missing: onTheForm } of entries) {
    const ids = wanted.get(job.id);
    if (!ids) continue;
    touched.push({ id: job.id, missing: onTheForm });
    // A question met on the form is carried by the remembered answer alone: the draft and its approval stay as they are.
    for (const question of asked) {
      if (!ids.has(question.questionId)) continue;
      filled += 1;
      labels.add(question.label);
    }
    if (!answers.some((answer) => ids.has(answer.questionId))) continue;
    const next = answers.map((answer) => {
      if (!ids.has(answer.questionId)) return answer;
      const updated = applyUserAnswer(answer, value);
      if (updated.needsInput) stillOpen += 1;
      else {
        filled += 1;
        labels.add(answer.label);
      }
      return updated;
    });
    const missing = countMissing(next);
    await draft.updateOne({
      $set: {
        answers: next,
        finalReviewStatus: missing ? "needs_input" : "ready",
        approvedAt: null,
        payloadHash: hashApplicationPayload({ answers: next, coverLetter: draft.coverLetterText, applyUrl: draft.applyUrl, resumeHash: draft.resumeHash }),
      },
    });
    if (!missing) {
      await AutoApplyJobCandidateModel.updateOne({ _id: job.id, status: "needs_input" }, { $set: { status: "prepared" }, $push: { stageHistory: { stage: "prepared", at: new Date(), note: "Answered once for all applications" } } });
    }
  }

  if ((args.remember || group.mustRemember) && filled) {
    for (const label of labels) {
      await AutoApplyMemoryModel.findOneAndUpdate(
        { userId: args.userId, scope: "reusable_profile", questionPattern: label },
        { $set: { answer: value, source: "user", provenance: ["Auto Apply open questions"], confidence: 1, consentedAt: new Date(), sessionId: args.sessionId } },
        { upsert: true },
      );
    }
    const field = POOLED[group.category];
    const stored = field ? preferenceValue(field, value) : "";
    if (field && stored) await UserModel.updateOne({ _id: args.userId }, { $set: { [`autoApplyPreferences.${field}`]: stored } });
  }
  await clearAnsweredBlocks(args.userId, touched);
  await logAutoApplyEvent({ userId: args.userId, sessionId: args.sessionId, type: "answered_once", message: `Answered "${group.label.slice(0, 80)}" once for ${filled} application${filled === 1 ? "" : "s"}.` });
  if (filled) await autoApproveReady({ sessionId: args.sessionId, userId: args.userId }).catch(() => undefined);
  return { filled, stillOpen };
}
