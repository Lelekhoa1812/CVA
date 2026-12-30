// Runs the local apply agent for approved applications and records what it did. The agent only touches an application the
// applicant approved, only submits when the session's apply mode says so, never retries an application it could not confirm,
// and keeps to a daily limit and a human pace.
import { reviewFinalPage } from "@/lib/jev/decisions";
import os from "node:os";
import path from "node:path";
import { connectToDatabase } from "@/lib/db";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { ApplicationSubmissionModel } from "@/lib/models/ApplicationSubmission";
import { AutoApplyJobCandidateModel, type AutoApplyJobCandidate } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { trackApplied } from "@/lib/jobs/tracker";
import { UserModel, type Profile } from "@/lib/models/User";
import { AutoApplyMemoryModel } from "@/lib/models/AutoApplyMemory";
import type { HydratedDocument } from "mongoose";
import type { BrowserContext, Page } from "playwright";
import { inspectHeldPage, isAgentEnabled, readField, runApplyAgent, type AgentMode, type AgentResult, type OpenField } from "./agent";
import { recordAppliedByUser } from "./applied";
import { mergePreferences } from "./candidate";
import { applicationBrowser } from "./chrome-session";
import { loadUserContext } from "./user-context";
import { heldCount, holdTab, MAX_HELD_TABS } from "./held-tabs";
import { answerOpenFields, mayWriteOpenAnswers, savedOpenAnswers, type OpenAnswer } from "./open-answers";
import { sha256 } from "./prepare";
import { requestAgentRun, RUNNING_STALE_MS } from "./worker";
import { draftMatchesApproval } from "./approved-content";
import { logAutoApplyEvent } from "./persistence";
import { claimSubmission, priorSubmission, settleSubmission } from "./submission-ledger";
import { buildAutofillPack } from "./pack";
import { classifyQuestion, isPersonalDeclarationQuestion, isSensitiveCategory, type DraftAnswer } from "./questions";
import { autoApplyFiltersSchema } from "./types";
import { releaseDailyPlace, reserveDailyPlace, sydneyDayStart } from "./daily-quota";
import { staleApprovalReason } from "./session-version";

/** The most applications the agent sends in one day, unless AUTO_APPLY_AGENT_DAILY_CAP says otherwise. */
export const DEFAULT_AGENT_DAILY_CAP = 60;
export const AGENT_DAILY_CAP = Math.max(1, Number(process.env.AUTO_APPLY_AGENT_DAILY_CAP) || DEFAULT_AGENT_DAILY_CAP);
const CAP_REASON = `Daily limit of ${AGENT_DAILY_CAP} agent submissions reached. It resets at midnight, Sydney time.`;
const UNLOCKED_REASON = "This application was prepared before its resume was locked, so it cannot be sent. Prepare it again, then approve it.";
const HEARTBEAT_MS = 30_000;
const PAUSE_MS: [number, number] = [4_000, 9_000];

declare global {
  var autoApplyAgentActive: Set<string> | undefined;
}
const active = globalThis.autoApplyAgentActive ?? new Set<string>();
globalThis.autoApplyAgentActive = active;

export function agentWorkDir(jobId: string) {
  return path.join(os.tmpdir(), "cva-agent", jobId);
}

export type AgentRunOutcome = AgentResult | { status: "skipped"; reason: string };

type PostingArgs = Parameters<typeof claimSubmission>[0];

/**
 * Takes a place of today's cap, then the posting's claim, just before Submit or Continue may be pressed. A place is given back when the claim is
 * refused. Concurrent sessions of one person cannot take more places than the cap.
 */
export async function reserveAgentSubmission(args: PostingArgs): Promise<{ ok: true; attemptId: string; day: string } | { ok: false; reason: string }> {
  const day = await reserveDailyPlace(args.userId, AGENT_DAILY_CAP);
  if (!day) return { ok: false, reason: CAP_REASON };
  // Nothing has been pressed yet, so a claim that fails for any reason gives the place back.
  const claim = await claimSubmission(args).catch(async (error: unknown) => {
    await releaseDailyPlace(args.userId, day);
    throw error;
  });
  if (!claim.ok) {
    await releaseDailyPlace(args.userId, day);
    return claim;
  }
  return { ok: true, attemptId: claim.attemptId, day };
}

/** An application that was not sent: its claim is removed and its place of the day is given back. */
export async function releaseAgentSubmission(args: { userId: string; attemptId: string; day: string }) {
  await settleSubmission(args.userId, args.attemptId, { state: "not_sent" });
  await releaseDailyPlace(args.userId, args.day);
}

/** Whether a session's apply mode lets the agent act at all, and how far. */
export function agentModeFor(applyMode: string): AgentMode | null {
  if (applyMode === "agent_submit") return "submit";
  if (applyMode === "agent_check") return "check";
  return null;
}

/** An application the agent already tried is not tried again on its own: a retry could send a duplicate or hit the same wall. */
export function agentShouldSkip(agent: { status?: string; running?: boolean; at?: Date | null } | null | undefined, force: boolean, now = Date.now()): string | null {
  if (!agent?.status && !agent?.running) return null;
  if (agent.running && agent.at && now - new Date(agent.at).getTime() < RUNNING_STALE_MS) return "The agent is already working on this application.";
  // Even a forced run never sends the same application twice.
  if (agent.status === "submitted") return "The agent already submitted this application.";
  if (agent.status === "uncertain") return "The agent pressed Submit but never saw a confirmation. Check your email or the employer's site first.";
  if (force) return null;
  if (agent.status === "failed") return "The employer's form rejected this application last time.";
  if (agent.status === "blocked") return "The agent was stopped by this form last time. Fix what it reported, or open the form yourself.";
  return null;
}

export async function agentApplyJob(args: { jobId: string; userId: string; mode: AgentMode; force?: boolean; signal?: AbortSignal; /** A waiting tab the applicant has dealt with. `attemptId` is the uncertain attempt whose Continue this tab is past. */ resume?: { page: Page; filled: boolean; attemptId?: string }; /** Tests only: no route passes these. */ allowLocalUrls?: boolean; browser?: BrowserContext; confirmTimeoutMs?: number }): Promise<AgentRunOutcome> {
  await connectToDatabase();
  const job = await AutoApplyJobCandidateModel.findOne({ _id: args.jobId, userId: args.userId });
  if (!job) return { status: "skipped", reason: "Application not found." };
  if (job.status !== "approved") return { status: "skipped", reason: "Approve this application first." };
  // Approved under an earlier session version (a password change, reset or sign-out everywhere since): nothing is done until it is approved again.
  const stale = await staleApprovalReason(args.jobId, args.userId);
  if (stale) {
    await AutoApplyJobCandidateModel.updateOne({ _id: job._id }, { $set: { lastError: stale } });
    return { status: "skipped", reason: stale };
  }
  const session = await AutoApplySessionModel.findOne({ _id: job.sessionId, userId: args.userId }).lean();
  const filters = autoApplyFiltersSchema.parse(session?.filters || {});
  // Submitting needs the applicant's explicit choice for the session; without it the agent only fills and checks.
  const mode: AgentMode = args.mode === "submit" && filters.applyMode === "agent_submit" ? "submit" : "check";

  // Only the same tab, carrying on after a Continue that may have sent this application, may finish it. Its claim is still uncertain, so no other run can take it.
  const continuing = args.resume?.attemptId && mode === "submit" ? await ApplicationSubmissionModel.findOne({ userId: args.userId, attemptId: args.resume.attemptId, state: "uncertain", jobCandidateId: job._id }).select("payloadHash").lean() : null;
  const skip = continuing ? null : agentShouldSkip(job.agent as { status?: string; running?: boolean; at?: Date | null } | undefined, Boolean(args.force));
  if (skip) return { status: "skipped", reason: skip };
  if (mode === "submit" && !continuing) {
    const prior = await priorSubmission(args.userId, job);
    if (prior) return { status: "skipped", reason: prior.reason };
    // An early look only. The place of the day is taken for real before each press, so runs that start together cannot pass the cap.
    const today = await ApplicationSubmissionModel.countDocuments({ userId: args.userId, by: "agent", createdAt: { $gte: sydneyDayStart() } });
    if (today >= AGENT_DAILY_CAP) return { status: "skipped", reason: CAP_REASON };
  }
  const draft = await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: job._id, userId: args.userId }).select("+resumePdf");
  if (!draft) return { status: "skipped", reason: "No prepared application." };
  if (!draftMatchesApproval(draft)) return { status: "skipped", reason: "This application changed after it was approved. Review and approve it again." };
  // A draft approved before its resume was locked has no resume to send. Its resume would be drawn from the profile at send time, so it is refused.
  if (!draft.resumeHash) {
    await AutoApplyJobCandidateModel.updateOne({ _id: job._id }, { $set: { lastError: UNLOCKED_REASON } });
    return { status: "skipped", reason: UNLOCKED_REASON };
  }
  if (continuing && continuing.payloadHash !== draft.payloadHash) return { status: "skipped", reason: "This application changed after Continue was pressed, so it was not sent. Check the employer's site before trying again." };

  const claimed = await AutoApplyJobCandidateModel.findOneAndUpdate(
    { _id: job._id, userId: args.userId, status: "approved", $or: [{ "agent.running": { $ne: true } }, { "agent.at": { $lt: new Date(Date.now() - RUNNING_STALE_MS) } }] },
    { $set: { "agent.running": true, "agent.mode": mode, "agent.at": new Date() } },
    { new: true },
  );
  if (!claimed) return { status: "skipped", reason: "The agent is already working on this application." };

  const user = await UserModel.findById(args.userId).select("profile").lean();
  const pack = buildAutofillPack({
    title: job.title,
    company: job.company,
    applyUrl: draft.applyUrl || job.applyUrl,
    provider: job.ats?.provider || "",
    answers: (draft.answers || []) as unknown as DraftAnswer[],
    coverLetter: draft.coverLetterText,
  });
  const jobRef = { jobId: job._id.toString(), sessionId: job.sessionId.toString() };
  const profile = (user?.profile || {}) as Partial<Profile>;
  const resumeHtml = draft.resumeHtml && draft.resumeHash === sha256(draft.resumeHtml) ? draft.resumeHtml : undefined;
  const resumePdf = draft.resumePdf?.length && draft.resumeHash === sha256(draft.resumePdf) ? new Uint8Array(draft.resumePdf) : undefined;
  const alive = (set: Record<string, unknown> = {}) => AutoApplyJobCandidateModel.updateOne({ _id: job._id, "agent.running": true }, { $set: { "agent.at": new Date(), ...set } }).catch(() => undefined);
  const heartbeat = setInterval(() => void alive(), HEARTBEAT_MS);
  // Only the answers that were entered into the form are recorded, so the applicant sees exactly what was sent.
  const added: OpenAnswer[] = [];
  const onAnswered = (answer: { label: string; value: string; source?: string }) => {
    added.push({ label: answer.label, value: answer.value, source: answer.source === "written" || answer.source === "default" ? answer.source : "saved" });
  };
  // Written answers are drafted only in submit mode, and each one is checked against the CV before it is used.
  const answerOpen = async (fields: OpenField[]) => {
    const { storedPreferences, memory } = await loadUserContext(args.userId);
    return answerOpenFields({ fields, profile, preferences: mergePreferences(storedPreferences), memory, job, mayWrite: mayWriteOpenAnswers(mode), signal: args.signal });
  };
  // A choice the page had picked is answered only from the applicant's own saved answers.
  const answerPicked = async (fields: OpenField[]) => {
    const { storedPreferences, memory } = await loadUserContext(args.userId);
    return savedOpenAnswers({ fields, profile, preferences: mergePreferences(storedPreferences), memory, job });
  };
  let tab: Page | null = null;
  let result: AgentResult;
  let attemptId = continuing && args.resume?.attemptId ? args.resume.attemptId : "";
  // The day whose place of the cap this run took, given back if the application is not sent.
  let slotDay = "";
  const beforeSubmit = async () => {
    // Stop, an edit or a withdrawn approval may have arrived while the form was being filled.
    if (args.signal?.aborted || (await isStopped(job.sessionId.toString()))) return { ok: false as const, reason: "You stopped the run before anything was sent." };
    // The apply mode is read again before every press: switching to "I do it myself" or "fills in, I send" mid-run must stop the agent.
    if (!(await sessionAllowsSubmit(job.sessionId.toString(), args.userId))) return { ok: false as const, reason: "You changed how Auto Apply handles this session, so nothing was sent." };
    const fresh = await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: job._id, userId: args.userId }).lean();
    if (!fresh || fresh.payloadHash !== draft.payloadHash || !draftMatchesApproval(fresh)) return { ok: false as const, reason: "This application changed while the form was being filled. Review and approve it again." };
    if (!(await AutoApplyJobCandidateModel.exists({ _id: job._id, userId: args.userId, status: "approved" }))) return { ok: false as const, reason: "This application is no longer approved, so it was not sent." };
    // A password change, reset or sign-out everywhere since the approval: nothing is pressed.
    const stale = await staleApprovalReason(job._id.toString(), args.userId);
    if (stale) return { ok: false as const, reason: stale };
    // Asked before every press; the posting is claimed once, and a place of today's cap is taken with it.
    if (attemptId) return { ok: true as const };
    const claim = await reserveAgentSubmission({ userId: args.userId, job, payloadHash: draft.payloadHash || "" });
    if (!claim.ok) return { ok: false as const, reason: claim.reason };
    attemptId = claim.attemptId;
    slotDay = claim.day;
    return { ok: true as const };
  };
  try {
    if (draft.resumeHash && !resumeHtml && !resumePdf) throw new Error("the approved resume could not be read. Prepare this application again");
    const context = args.browser ?? (args.allowLocalUrls ? undefined : await applicationBrowser(args.userId));
    result = await runApplyAgent({
      beforeSubmit, checkFinalPage: (page) => reviewFinalPage(page, { signal: args.signal }), context, resume: args.resume, resumeHtml, resumePdf, answerOpen, answerPicked, onAnswered, onHold: heldCount() < MAX_HELD_TABS ? (page) => { tab = page; } : undefined, onStep: async (step) => void (await alive({ "agent.step": step })),
       allowLocalUrls: args.allowLocalUrls, confirmTimeoutMs: args.confirmTimeoutMs, pack, profile, mode, workDir: agentWorkDir(jobRef.jobId), signal: args.signal,
    });
  } catch (error) {
    result = { status: attemptId ? "uncertain" : "failed", reason: `The agent could not ${attemptId ? "finish after pressing Submit" : "run"}: ${error instanceof Error ? error.message.split("\n")[0] : "unknown error"}`, filled: 0, total: 0, missing: [], url: pack.job.applyUrl, pressed: Boolean(attemptId) };
  } finally {
    clearInterval(heartbeat);
  }

  if (attemptId) {
    // Released only when nothing can have arrived: Submit was never pressed, or the employer's form refused the answers. Everything else stays claimed.
    const released = result.status !== "submitted" && (result.pressed === false || result.status === "failed");
    if (released) await releaseAgentSubmission({ userId: args.userId, attemptId, day: slotDay });
    else await settleSubmission(args.userId, attemptId, result.status === "submitted" ? { state: "submitted", confirmation: result.confirmation, url: result.url } : { state: "uncertain", url: result.url });
  }
  const { jobId, sessionId } = jobRef;
  const record = { status: result.status, mode, reason: result.reason, stop: result.stop || "", filled: result.filled, total: result.total, missing: result.missing, confirmation: result.confirmation || "", screenshot: result.screenshot || "", at: new Date(), running: false, step: "", waiting: Boolean(tab && result.held), added };
  if (result.status === "submitted") {
    await AutoApplyJobCandidateModel.updateOne(
      { _id: job._id },
      { $set: { status: "applied", appliedAt: new Date(), lastError: "", agent: record }, $push: { stageHistory: { stage: "applied", at: new Date(), note: `Submitted by the local agent: the employer's page said "${result.confirmation}"` } } },
    );
    await trackApplied(args.userId, job);
    await draft.updateOne({ $set: { finalReviewStatus: "applied", submittedAt: new Date() } });
    await logAutoApplyEvent({ userId: args.userId, sessionId, jobCandidateId: jobId, type: "applied_by_agent", message: `Submitted by the agent: ${job.title} at ${job.company}. The employer's page confirmed it.` });
  } else {
    await AutoApplyJobCandidateModel.updateOne({ _id: job._id }, { $set: { agent: record, lastError: result.status === "ready" ? "" : result.reason } });
    const text = {
      ready: `Checked by the agent: ${job.title} at ${job.company} is filled and complete (${result.filled} of ${result.total} fields). Nothing was sent.`,
      blocked: `The agent stopped on ${job.title} at ${job.company}: ${result.reason}`,
      failed: `The agent could not finish ${job.title} at ${job.company}: ${result.reason}`,
      uncertain: `${job.title} at ${job.company}: ${result.reason}`,
    }[result.status];
    await logAutoApplyEvent({ userId: args.userId, sessionId, jobCandidateId: jobId, type: `agent_${result.status}`, message: text });
  }
  if (tab && result.held) await waitForApplicant({ tab, result, job, args, attemptId: result.pressed ? attemptId : "" });
  return result;
}

/** Keeps the tab open and carries on once the applicant has done their part. */
async function waitForApplicant({ tab, result, job, args, attemptId }: { tab: Page; result: AgentResult; job: HydratedDocument<AutoApplyJobCandidate>; args: Parameters<typeof agentApplyJob>[0]; attemptId: string }) {
  const jobId = job._id.toString();
  const sessionId = job.sessionId.toString();
  const notWaiting = (set: Record<string, unknown> = {}) => AutoApplyJobCandidateModel.updateOne({ _id: job._id }, { $set: { "agent.waiting": false, ...set } });
  await holdTab({
    jobId, page: tab, result, filled: result.filled > 0,
    carryOn: async (page, filled) => {
      await rememberTyped(args.userId, sessionId, page, result.missing);
      await notWaiting();
      if (await isStopped(sessionId)) return;
      const next = await agentApplyJob({ ...args, signal: undefined, force: true, resume: { page, filled, attemptId: attemptId || undefined } });
      if (next.status === "skipped") await notWaiting({ lastError: next.reason });
    },
    // The tab does not carry on under an approval that a password change or sign-out everywhere has since ended.
    stillAllowed: () => staleApprovalReason(jobId, args.userId),
    sentByUser: async () => {
      await notWaiting();
      await recordAppliedByUser(args.userId, job, "You sent it in the agent's window and the employer's page confirmed it");
    },
    closed: async (reason) => {
      await notWaiting({ "agent.reason": reason || "You closed its tab. Run the agent again to go back to this form." });
    },
  });
}

/** A question the applicant answered in the form is not asked again. Personal and sensitive answers are never kept this way. */
async function rememberTyped(userId: string, sessionId: string, page: Page, labels: string[]) {
  if (!labels.length) return;
  const { form } = await inspectHeldPage(page);
  for (const label of labels) {
    if (isPersonalDeclarationQuestion(label) || isSensitiveCategory(classifyQuestion(label, "text"))) continue;
    const answer = await readField(form, label);
    if (!answer || answer.length > 2_000) continue;
    await AutoApplyMemoryModel.updateOne(
      { userId, scope: "reusable_profile", questionPattern: label },
      { $set: { answer, source: "user", provenance: ["Typed into an application form"], confidence: 1, consentedAt: new Date(), sessionId } },
      { upsert: true },
    );
  }
}

/** Whether the session's apply mode still lets the agent press Submit or Continue. Read from the database each time, never from the run's start. */
async function sessionAllowsSubmit(sessionId: string, userId: string) {
  const session = await AutoApplySessionModel.findOne({ _id: sessionId, userId }).select("filters").lean();
  return autoApplyFiltersSchema.parse(session?.filters || {}).applyMode === "agent_submit";
}

async function isStopped(sessionId: string) {
  const session = await AutoApplySessionModel.findById(sessionId).select("run status").lean();
  return Boolean(session && (session.run?.phase === "cancelled" || session.status === "stopped"));
}

const pause = (signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, PAUSE_MS[0] + Math.random() * (PAUSE_MS[1] - PAUSE_MS[0]));
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });

/** Works through the session's approved applications one at a time, at a human pace. */
export async function agentApplySession(args: { sessionId: string; userId: string; mode: AgentMode; force?: boolean; signal?: AbortSignal }) {
  if (!isAgentEnabled() || active.has(args.sessionId)) return { ran: 0, submitted: 0, stopped: 0 };
  active.add(args.sessionId);
  const counts = { ran: 0, submitted: 0, stopped: 0 };
  try {
    await connectToDatabase();
    const jobs = await AutoApplyJobCandidateModel.find({ sessionId: args.sessionId, userId: args.userId, status: "approved" }).sort({ fitScore: -1 }).select("_id").lean();
    if (!jobs.length) return counts;
    await logAutoApplyEvent({ userId: args.userId, sessionId: args.sessionId, type: "agent_started", message: `The agent is ${args.mode === "submit" ? "applying to" : "checking"} ${jobs.length} approved application${jobs.length === 1 ? "" : "s"}.` });
    for (const [index, job] of jobs.entries()) {
      if (args.signal?.aborted || (await isStopped(args.sessionId))) break;
      const outcome = await agentApplyJob({ jobId: job._id.toString(), userId: args.userId, mode: args.mode, force: args.force, signal: args.signal });
      if (outcome.status === "skipped") continue;
      counts.ran += 1;
      if (outcome.status === "submitted") counts.submitted += 1;
      else if (outcome.status !== "ready") counts.stopped += 1;
      if (index < jobs.length - 1) await pause(args.signal);
    }
    await logAutoApplyEvent({ userId: args.userId, sessionId: args.sessionId, type: "agent_finished", message: args.mode === "submit" ? `The agent finished: ${counts.submitted} submitted, ${counts.stopped} handed back to you.` : `The agent finished checking: ${counts.ran - counts.stopped} ready, ${counts.stopped} handed back to you.` });
  } finally {
    active.delete(args.sessionId);
  }
  return counts;
}

/** Starts the agent for a session when its apply mode asks for it. Safe to call after every approval: it does nothing otherwise. */
export async function kickAgent(args: { sessionId: string; userId: string }) {
  try {
    await connectToDatabase();
    const session = await AutoApplySessionModel.findOne({ _id: args.sessionId, userId: args.userId }).lean();
    const mode = agentModeFor(autoApplyFiltersSchema.parse(session?.filters || {}).applyMode);
    if (!mode) return;
    if (isAgentEnabled()) await agentApplySession({ ...args, mode });
    // Without a browser here, the request waits for the agent on the applicant's own computer.
    else await requestAgentRun({ ...args, mode });
  } catch (error) {
    console.warn("auto-apply agent could not start", error instanceof Error ? error.message : error);
  }
}
