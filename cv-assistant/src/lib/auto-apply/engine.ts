// Auto Apply pipeline: discover -> resolve -> score -> select -> prepare. Designed for serverless: every stage
// persists incrementally, uses bounded concurrency and deadlines, and can be resumed by running it again.
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db";
import { reportFailure } from "@/lib/report";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { streamSearchJobs } from "@/lib/search/server/stream";
import type { JobSearchResult } from "@/lib/search/types";
import { autoApproveReady } from "./approval";
import { loadUserContext } from "./user-context";
import { buildCandidateSummary, candidateContact, hasUsableProfile, mergePreferences } from "./candidate";
import { candidateLevel, seniorityPenalty } from "./seniority";
import { resolveJobLevels } from "@/lib/jev/decisions";
import { findDifferentFieldJobs } from "@/lib/jev/profile-decisions";
import { redactionContextFromProfile } from "@/lib/jev/redact";
import { detectAts, safeHttpUrl, isJobBoardUrl } from "./ats";
import { buildRoleMatcher, discoverFromDirectory, mapWithConcurrency, matchesLocation, matchesRole, resolveJob, type ResolvedJob } from "./discovery";
import { scoreJobsWithLlm } from "./fit";
import { hashApplicationPayload, prepareApplication } from "./prepare";
import { lockResume } from "./resume-choice";
import { logAutoApplyEvent } from "./persistence";
import { postingKey, takenPostings } from "./submission-ledger";
import { answerDeterministically, classifyQuestion, countMissing, type ApplicantPreferences, type DraftAnswer, type FormQuestion } from "./questions";
import { fromSearchResult, rankAutoApplyCandidates, type RankableJob } from "./ranking";
import { PREPARE_LOCK_MS, RUN_STALL_MS, normalizeStage } from "./state";
import { currentUserVersion, versionMatches } from "./session-version";
import { autoApplyFiltersSchema, toSearchRequest } from "./types";

export const RUN_BUDGET_MS = 270_000;
/** A run lives at most 300 s on the platform and one application can take 100-200 s (the letter alone is 80-150 s), so a new application only starts early in the run. */
export const PREPARE_START_CUTOFF_MS = 100_000;
/** Every application in a run must finish before this point, just inside the 300 s function limit, so nothing is killed mid-write. */
export const PREPARE_HARD_DEADLINE_MS = 285_000;
const SCORE_TOP_N = 28;
const SELECT_MIN_SCORE = 62;
const BOARD_CRAWL_MS = 70_000;

class PipelineAbort extends Error {}

export { loadUserContext };

// Motivation vs Logic:
// Motivation: Stop wrote phase "cancelled", and the next progress write of the running pipeline replaced it, so the run carried on. A second Start
// after Stop could also leave two pipelines working on one session.
// Logic: claimRun gives each run an id. A progress write only lands while that id is current and the run is not cancelled; a run that has lost its
// id, or was cancelled, stops at its next checkpoint.
async function setRun(run: { sessionId: string; runId: string }, phase: string, message: string, stats?: Record<string, number>, status?: string) {
  const set: Record<string, unknown> = {
    "run.phase": phase,
    "run.message": message,
    "run.updatedAt": new Date(),
  };
  if (stats) set["run.stats"] = stats;
  if (status) set.status = status;
  await AutoApplySessionModel.updateOne({ _id: run.sessionId, "run.id": run.runId, "run.phase": { $ne: "cancelled" } }, { $set: set });
}

export async function isCancelled(sessionId: string, runId: string) {
  const session = await AutoApplySessionModel.findById(sessionId).select("run status userId").lean();
  if (!session) return false;
  if (session.run?.phase === "cancelled" || session.status === "stopped" || session.run?.id !== runId) return true;
  // A password change, reset or sign-out everywhere after this search began stops it at its next checkpoint.
  return !versionMatches(session.run?.userVersion, await currentUserVersion(String(session.userId)));
}

/**
 * Keeps run.updatedAt fresh while a pipeline is alive. If the serverless function is cut off the heartbeat stops,
 * and the session is recognised as stalled instead of showing "preparing" forever.
 */
export function startHeartbeat(sessionId: string, runId: string) {
  const timer = setInterval(() => {
    void AutoApplySessionModel.updateOne({ _id: sessionId, "run.id": runId, "run.phase": { $in: ["searching", "scoring", "preparing"] } }, { $set: { "run.updatedAt": new Date() } }).catch((error: unknown) => console.warn("auto-apply heartbeat failed", error instanceof Error ? error.message : error));
  }, 20_000);
  return () => clearInterval(timer);
}

/** Claim the run lock. Returns the new run's id, or null when another run is active (and not stale). */
export async function claimRun(sessionId: string, userId: string): Promise<string | null> {
  const runId = randomUUID();
  const staleBefore = new Date(Date.now() - RUN_STALL_MS);
  // The search is tied to the account's session version as it is now, so a change made later stops it.
  const version = await currentUserVersion(userId);
  if (version === null) return null;
  const claimed = await AutoApplySessionModel.findOneAndUpdate(
    {
      _id: sessionId,
      userId,
      $or: [
        { "run.phase": { $nin: ["searching", "scoring", "preparing"] } },
        { "run.updatedAt": { $lt: staleBefore } },
        { "run.updatedAt": null },
      ],
    },
    { $set: { "run.id": runId, "run.phase": "searching", "run.message": "Starting", "run.startedAt": new Date(), "run.updatedAt": new Date(), "run.userVersion": version, "run.stats": {}, status: "searching", lastError: "" } },
    { new: true },
  );
  return claimed ? runId : null;
}

function dedupeKeyFor(job: { title: string; company: string; location: string }) {
  const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const squash = (value: string) => norm(value).replace(/\b(pty|ltd|limited|inc|incorporated|llc|corp|corporation|group|australia|aus|au|anz)\b/g, " ").replace(/\s+/g, "");
  const city = norm(job.location).split(" ").slice(0, 1).join(" ");
  return `${norm(job.title)}::${squash(job.company)}::${city}`;
}

/** A board row with neither company nor location cannot be verified or applied to sensibly. */
function placeholderless(result: { company?: string; location?: string }) {
  return Boolean((result.company || "").trim() || (result.location || "").trim());
}

/** "AI Software Engineer / Senior Engineer AI Software Engineer": keep the first title when a slash part repeats it. */
export function cleanTitle(title: string) {
  const text = title.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
  const [first, ...rest] = text.split(/\s+\/\s+/);
  if (rest.length && rest.some((part) => part.toLowerCase().endsWith(first.toLowerCase()))) return first.trim();
  return text;
}

type Candidate = RankableJob & { discoveredVia: string; postedAt: string; snippet: string; applyUrl: string };

function isPlaceholder(company: string) {
  return !company.trim() || /^(tbh|unknown|confidential)$/i.test(company.trim());
}

export async function runPipeline(args: { sessionId: string; userId: string; runId: string; /** Leave every approval to the person. */ hold?: boolean }) {
  const startedAt = Date.now();
  const { sessionId, userId, runId } = args;
  const run = { sessionId, runId };
  const stats: Record<string, number> = {};
  const checkpoint = async () => {
    if (await isCancelled(sessionId, runId)) throw new PipelineAbort("Run cancelled.");
  };
  const stopHeartbeat = startHeartbeat(sessionId, runId);
  try {
    await connectToDatabase();
    const session = await AutoApplySessionModel.findOne({ _id: sessionId, userId });
    if (!session) throw new Error("Session not found.");
    const { profile } = await loadUserContext(userId);
    if (!hasUsableProfile(profile)) throw new Error("Add your CV to your profile first so applications can be tailored to you.");
    const filters = autoApplyFiltersSchema.parse(session.filters || {});
    const targetLocation = filters.location.trim() || "Australia";
    const candidateSummary = buildCandidateSummary(profile);
    const roleMatcher = buildRoleMatcher(session.prompt);

    // 1) Discover from employer ATS boards and job boards in parallel.
    await setRun(run, "searching", "Searching employer career sites and job boards", stats, "searching");
    await logAutoApplyEvent({ userId, sessionId, type: "search_started", message: `Searching for "${session.prompt}" in ${targetLocation}.` });
    const boardSignal = AbortSignal.timeout(BOARD_CRAWL_MS);
    const boardResults: JobSearchResult[] = [];
    const blocked = new Set<string>();
    const boardTask = (async () => {
      try {
        for await (const event of streamSearchJobs(toSearchRequest(session.prompt, filters), { signal: boardSignal })) {
          if (event.type === "result") boardResults.push(event.result);
          if (event.type === "complete") event.blockedSources.forEach((source) => blocked.add(source));
          if (event.type === "source-progress" && event.status === "blocked") blocked.add(event.source);
        }
      } catch {
        // A timed-out or failing crawl keeps whatever it found so far.
      }
    })();
    const directoryTask = discoverFromDirectory({ prompt: session.prompt, location: targetLocation });
    const [directory] = await Promise.all([directoryTask, boardTask]);
    await checkpoint();

    const merged = new Map<string, Candidate>();
    for (const posting of directory.postings) {
      const key = dedupeKeyFor(posting);
      merged.set(key, {
        id: posting.jobId,
        source: posting.provider,
        title: posting.title,
        company: posting.company,
        location: posting.location,
        snippet: posting.descriptionText.slice(0, 400),
        descriptionText: posting.descriptionText,
        listingUrl: posting.listingUrl,
        applicationUrl: posting.applyUrl,
        applicationUrlType: "external",
        dedupeKey: `ats:${posting.provider}:${posting.board}:${posting.jobId}`,
        discoveredVia: "career_site",
        postedAt: posting.postedAt,
        applyUrl: posting.applyUrl,
      });
    }
    for (const result of boardResults) {
      const key = dedupeKeyFor(result);
      const placeholder = isPlaceholder(result.company);
      if (merged.has(key) && !placeholder) continue;
      if (!placeholderless(result)) continue;
      if (result.location && !matchesLocation(result.location, targetLocation, "")) continue;
      const boardKey = placeholder ? `${key}::${result.source}` : key;
      if (merged.has(boardKey)) continue;
      merged.set(boardKey, {
        ...fromSearchResult(result),
        discoveredVia: "job_board",
        postedAt: result.postedText || "",
        snippet: result.snippet || "",
        applyUrl: safeHttpUrl(result.applicationUrl) || safeHttpUrl(result.listingUrl),
      });
    }
    stats.found = merged.size;
    stats.careerSite = directory.postings.length;
    stats.boardResults = boardResults.length;
    stats.blockedSources = blocked.size;

    // 2) Heuristic ranking for every job, which decides who gets deep resolution.
    await setRun(run, "scoring", `Analysing ${merged.size} roles`, stats, "scoring");
    const ranked = rankAutoApplyCandidates({
      jobs: [...merged.values()],
      prompt: session.prompt,
      groundTruthSnapshot: session.sessionGroundTruthSnapshot as { items?: [] },
      mustHaveKeywords: filters.mustHaveKeywords,
      excludeKeywords: filters.excludeKeywords,
      companyBlacklist: filters.companyBlacklist,
    });
    const extraByKey = new Map([...merged.values()].map((candidate) => [candidate.dedupeKey, candidate]));
    const ordered = ranked
      .map((job) => ({ job, extra: extraByKey.get(job.dedupeKey) as Candidate | undefined }))
      .sort((left, right) => right.job.fitScore + (right.extra?.discoveredVia === "career_site" ? 12 : 0) - (left.job.fitScore + (left.extra?.discoveredVia === "career_site" ? 12 : 0)));
    // One posting can arrive under several requisition ids or boards: keep the best-ranked row per apply URL.
    const seenApply = new Set<string>();
    for (const entry of ordered) {
      const url = safeHttpUrl(entry.job.applicationUrl) || "";
      if (!url) continue;
      if (seenApply.has(url)) entry.job.status = "skipped";
      else seenApply.add(url);
    }
    for (const entry of ordered) {
      entry.job.title = cleanTitle(entry.job.title);
    }
    const eligible = ordered.filter((entry) => entry.job.status !== "skipped");
    const deep = eligible.slice(0, SCORE_TOP_N);

    // 3) Resolve employer forms for the best candidates, then score with the LLM.
    const resolvedByKey = new Map<string, ResolvedJob>();
    await mapWithConcurrency(deep, 6, async ({ job, extra }) => {
      if (Date.now() - startedAt > RUN_BUDGET_MS * 0.6) return;
      try {
        const resolved = await resolveJob({
          title: job.title,
          company: job.company,
          location: job.location,
          listingUrl: job.listingUrl || "",
          applyUrl: job.applicationUrl || extra?.applyUrl || "",
          descriptionText: job.descriptionText || "",
          targetLocation,
          signal: AbortSignal.timeout(20_000),
        });
        resolvedByKey.set(job.dedupeKey, resolved);
      } catch {
        // The job keeps its board data and is resolved again at prepare time.
      }
    });
    stats.resolved = resolvedByKey.size;
    stats.employerForms = [...resolvedByKey.values()].filter((entry) => entry.formSource === "employer_schema").length;
    await checkpoint();
    await setRun(run, "scoring", "Scoring fit against your CV", stats, "scoring");

    const fitInputs = deep.map(({ job }) => ({
      id: job.dedupeKey,
      title: job.title,
      company: resolvedByKey.get(job.dedupeKey)?.company || job.company,
      location: job.location,
      description: resolvedByKey.get(job.dedupeKey)?.descriptionText || job.descriptionText || job.snippet || "",
    }));
    const fits = await scoreJobsWithLlm({ candidate: candidateSummary, targetRole: session.prompt, jobs: fitInputs, signal: AbortSignal.timeout(90_000) });
    const seniority = candidateLevel((profile?.experiences || []).map((experience) => experience.role));
    stats.llmScored = fits.size;
    const jobLevels = await resolveJobLevels(ordered.map(({ job }) => job.title), { signal: AbortSignal.timeout(15_000) });
    // Jev (JEV_SEND_PROFILE on) names the jobs that sit in a different field from the applicant's past role titles. Only costs points, never adds them.
    const differentField = await findDifferentFieldJobs(ordered.map(({ job }) => job.title), (profile?.experiences || []).map((experience) => experience.role || ""), { redaction: redactionContextFromProfile(profile), signal: AbortSignal.timeout(15_000) });

    // 4) Persist every candidate. User-owned stages are never overwritten by a re-run.
    const operations = ordered.map(({ job, extra }) => {
      const resolved = resolvedByKey.get(job.dedupeKey);
      const fit = fits.get(job.dedupeKey);
      const ats = resolved ? resolved.ats : detectAts(job.applicationUrl || job.listingUrl);
      let score = fit ? fit.score : Math.min(job.fitScore, 58);
      // Guards the model cannot talk its way past: the posting's own location must fit, and a board result needs a matching title.
      const finalLocation = (resolved?.location || job.location || "").trim();
      if (!finalLocation) score = Math.min(score, SELECT_MIN_SCORE - 1);
      else if (!matchesLocation(finalLocation, targetLocation, "")) score = Math.min(score, 40);
      if (extra?.discoveredVia === "job_board" && !matchesRole(job.title, roleMatcher)) score = Math.min(score, 74);
      // A clear seniority mismatch costs points whatever the model said, and the reason goes in the gaps the applicant sees.
      const seniorityCheck = seniorityPenalty(job.title, seniority, jobLevels.get(job.title.trim())?.level);
      score = Math.max(0, score - seniorityCheck.penalty);
      const fieldMismatch = differentField.has(job.title.trim());
      if (fieldMismatch) score = Math.max(0, score - 12);
      const reasons = fit?.reasons.length ? fit.reasons : job.fitReasons;
      const gaps = [...(fit?.gaps || job.missingRequirements)];
      if (seniorityCheck.note && !gaps.includes(seniorityCheck.note)) gaps.unshift(seniorityCheck.note);
      if (fieldMismatch) gaps.unshift("This role looks to be in a different field from your past roles.");
      const applyUrl = resolved?.applyUrl || safeHttpUrl(job.applicationUrl) || safeHttpUrl(job.listingUrl);
      const company = resolved?.company && !isPlaceholder(resolved.company) ? resolved.company : job.company;
      return {
        updateOne: {
          filter: { sessionId: new Types.ObjectId(sessionId), dedupeKey: job.dedupeKey },
          update: {
            $set: {
              userId: new Types.ObjectId(userId),
              source: String(job.source),
              sourceJobId: job.id || "",
              title: job.title,
              company,
              location: resolved?.location || job.location,
              url: safeHttpUrl(job.listingUrl),
              applyUrl,
              applyUrlType: ats.provider === "jobboard" || ats.provider === "unknown" ? "board-detail" : "external",
              descriptionText: (resolved?.descriptionText || job.descriptionText || "").slice(0, 20000),
              snippet: (job.snippet || "").slice(0, 400),
              postedAt: extra?.postedAt || "",
              discoveredVia: extra?.discoveredVia || "job_board",
              fitScore: score,
              heuristicScore: job.fitScore,
              fitVerdict: fit?.verdict || "",
              scoredBy: fit ? "llm" : "heuristic",
              fitReasons: reasons,
              fitGaps: gaps,
              missingRequirements: gaps,
              riskFlags: job.riskFlags.filter((flag) => !flag.startsWith("restricted")),
              applicationStrategy: resolved?.formSource === "employer_schema" ? "Employer application form read; answers drafted from your profile." : "Standard application pack prepared for this listing.",
              ats: resolved ? { provider: ats.provider, board: ats.board, jobId: ats.jobId, matchedBy: resolved.ats.matchedBy, confidence: resolved.ats.confidence } : { provider: ats.provider, board: ats.board, jobId: ats.jobId, matchedBy: "", confidence: 0 },
              formSource: resolved?.formSource || "",
              questions: resolved?.questions || [],
              resolvedAt: resolved ? new Date() : null,
              resolutionNotes: resolved?.notes || [],
            },
            $setOnInsert: { dedupeKey: job.dedupeKey, status: job.status === "skipped" ? "skipped" : "discovered", stageHistory: [{ stage: "discovered", at: new Date(), note: "Found by search" }] },
          },
          upsert: true,
        },
      };
    });
    if (operations.length) await AutoApplyJobCandidateModel.bulkWrite(operations as never, { ordered: false });
    await AutoApplyJobCandidateModel.updateMany(
      { sessionId, status: "discovered", fitScore: { $gte: SELECT_MIN_SCORE }, riskFlags: { $not: { $elemMatch: { $regex: "^(blacklisted|excluded)" } } } },
      { $set: { status: "shortlisted" } },
    );
    await logAutoApplyEvent({ userId, sessionId, type: "search_completed", message: `Found ${merged.size} roles (${directory.postings.length} on employer career sites). Scored the top ${fits.size} against your CV.`, payload: stats });
    await checkpoint();

    if (session.mode === "manual_curate") {
      await setRun(run, "idle", "Pick the roles you want, then prepare them", stats, "awaiting_selection");
      return { stats };
    }

    // 5) Autopilot: select the best matches up to the application limit and prepare them.
    await autoSelect(sessionId, filters.applicationLimit, userId);
    await preparePending({ sessionId, userId, runId, startedAt, stats, hold: args.hold });
    return { stats };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Run failed.";
    if (error instanceof PipelineAbort) {
      await AutoApplySessionModel.updateOne({ _id: sessionId, "run.id": runId }, { $set: { "run.phase": "idle", "run.message": "Stopped", "run.updatedAt": new Date(), status: "stopped", stoppedAt: new Date() } });
      await logAutoApplyEvent({ userId, sessionId, type: "run_cancelled", message: "Run stopped." });
    } else {
      reportFailure("auto-apply-run", error, { seconds: Math.round((Date.now() - startedAt) / 1000) });
      await AutoApplySessionModel.updateOne({ _id: sessionId, "run.id": runId }, { $set: { "run.phase": "failed", "run.message": message, "run.updatedAt": new Date(), status: "failed", lastError: message } });
      await logAutoApplyEvent({ userId, sessionId, type: "run_failed", message });
    }
    return { stats, error: message };
  } finally {
    stopHeartbeat();
  }
}

export async function autoSelect(sessionId: string, limit: number, userId: string) {
  const active = await AutoApplyJobCandidateModel.countDocuments({
    sessionId,
    status: { $in: ["selected", "preparing", "needs_input", "prepared", "approved", "applied", "ready_for_review", "submitted"] },
  });
  const slots = Math.max(0, limit - active);
  if (!slots) return 0;
  const pool = await AutoApplyJobCandidateModel.find({ sessionId, status: { $in: ["shortlisted"] }, fitScore: { $gte: SELECT_MIN_SCORE } })
    .select("_id fitScore formSource applyUrl url")
    .lean();
  const taken = await takenPostings(userId, sessionId);
  // Roles whose real employer form was read can be autofilled end to end, so they get a small ordering bonus.
  const picks = pool
    .filter((job) => ![job.applyUrl, job.url].some((url) => url && taken.has(postingKey({ url }))))
    .map((job) => ({ _id: job._id, rank: job.fitScore + (job.formSource === "employer_schema" ? 6 : 0) }))
    .sort((left, right) => right.rank - left.rank)
    .slice(0, slots);
  if (!picks.length) return 0;
  await AutoApplyJobCandidateModel.updateMany(
    { _id: { $in: picks.map((pick) => pick._id) } },
    { $set: { status: "selected" }, $push: { stageHistory: { stage: "selected", at: new Date(), note: "Auto-selected by fit" } } },
  );
  return picks.length;
}

/** `only` keeps the run to one job; `scored` is waited for before the auto-approve rule reads the fit. */
export async function preparePending(args: { sessionId: string; userId: string; runId: string; startedAt?: number; stats?: Record<string, number>; only?: string; scored?: Promise<unknown>; hold?: boolean }) {
  const startedAt = args.startedAt || Date.now();
  const stats = args.stats || {};
  const pending = await AutoApplyJobCandidateModel.find({ sessionId: args.sessionId, status: "selected", ...(args.only ? { _id: args.only } : {}) }).sort({ fitScore: -1 }).select("_id").lean();
  stats.toPrepare = pending.length;
  if (!pending.length) {
    await setRun(args, "idle", "Nothing left to prepare", stats, "review");
    return;
  }
  await setRun(args, "preparing", pending.length === 1 ? "Preparing your application" : `Preparing ${pending.length} applications`, stats, "preparing");
  let done = 0;
  await mapWithConcurrency(pending, 3, async (entry) => {
    if (Date.now() - startedAt > PREPARE_START_CUTOFF_MS) return;
    if (await isCancelled(args.sessionId, args.runId)) return;
    const result = await prepareJobById({ jobId: entry._id.toString(), userId: args.userId, deadlineAt: startedAt + PREPARE_HARD_DEADLINE_MS });
    done += 1;
    stats.prepared = (stats.prepared || 0) + (result === "prepared" ? 1 : 0);
    stats.needsInput = (stats.needsInput || 0) + (result === "needs_input" ? 1 : 0);
    stats.failed = (stats.failed || 0) + (result === "failed" ? 1 : 0);
    await setRun(args, "preparing", `Prepared ${done} of ${pending.length}`, stats, "preparing");
  });
  if (await isCancelled(args.sessionId, args.runId)) {
    await AutoApplySessionModel.updateOne({ _id: args.sessionId, "run.id": args.runId }, { $set: { "run.phase": "idle", "run.message": "Stopped", "run.updatedAt": new Date(), status: "stopped", stoppedAt: new Date() } });
    await logAutoApplyEvent({ userId: args.userId, sessionId: args.sessionId, type: "run_cancelled", message: "Run stopped." });
    return;
  }
  await args.scored;
  // The applicant's auto-approve rule: complete drafts with nothing to check are approved without waiting for a click.
  const none = { approved: 0, held: 0 };
  // A run nobody is watching approves nothing, even when the rule was switched on after it started.
  const auto = args.hold ? none : await autoApproveReady({ sessionId: args.sessionId, userId: args.userId }).catch(() => none);
  if (auto.approved) stats.autoApproved = auto.approved;
  if (auto.held) stats.autoHeld = auto.held;
  const remaining = await AutoApplyJobCandidateModel.countDocuments({ sessionId: args.sessionId, status: "selected" });
  const message = remaining
    ? `${remaining} more ${remaining === 1 ? "application is" : "applications are"} queued. Open Matches and press Prepare to continue.`
    : stats.failed === pending.length
      ? `${pending.length === 1 ? "The application" : "The applications"} could not be prepared. Open Matches and press Retry.`
      : pending.length === 1 ? "Application ready to review" : "Applications ready to review";
  await setRun(args, "idle", message, stats, "review");
  await logAutoApplyEvent({ userId: args.userId, sessionId: args.sessionId, type: "prepare_completed", message, payload: stats });
}

export type PrepareOutcome = "prepared" | "needs_input" | "failed" | "busy" | "missing";

export async function prepareJobById(args: { jobId: string; userId: string; force?: boolean; deadlineAt?: number }): Promise<PrepareOutcome> {
  await connectToDatabase();
  const staleBefore = new Date(Date.now() - PREPARE_LOCK_MS);
  const lockable = ["discovered", "shortlisted", "selected", "needs_input", "prepared", "failed"];
  // Typed loosely on purpose: Mongoose 9's strict filter typing rejects the mixed $or with a Date comparison.
  const lockFilter: Record<string, unknown> = {
    _id: args.jobId,
    userId: args.userId,
    $or: [{ status: { $in: lockable } }, { status: "preparing", preparingStartedAt: { $lt: staleBefore } }],
  };
  const job = await AutoApplyJobCandidateModel.findOneAndUpdate(
    lockFilter,
    { $set: { status: "preparing", preparingStartedAt: new Date(), lastError: "" }, $inc: { attempts: 1 } },
    { new: true },
  );
  if (!job) return (await AutoApplyJobCandidateModel.exists({ _id: args.jobId, userId: args.userId })) ? "busy" : "missing";

  const sessionId = job.sessionId.toString();
  try {
    const session = await AutoApplySessionModel.findOne({ _id: job.sessionId, userId: args.userId });
    const filters = autoApplyFiltersSchema.parse(session?.filters || {});
    const { profile, storedPreferences, memory } = await loadUserContext(args.userId);
    const preferences = mergePreferences(storedPreferences, session?.preferences as Partial<ApplicantPreferences>);
    const cached: ResolvedJob | null =
      job.questions?.length && job.formSource
        ? {
            ats: { provider: (job.ats?.provider || "unknown") as ResolvedJob["ats"]["provider"], board: job.ats?.board || "", jobId: job.ats?.jobId || "", matchedBy: (job.ats?.matchedBy || "none") as ResolvedJob["ats"]["matchedBy"], confidence: job.ats?.confidence || 0 },
            applyUrl: job.applyUrl || job.url,
            listingUrl: job.url,
            descriptionText: job.descriptionText,
            // Forms read before a classifier fix keep their old categories: a long consent statement that mentions the resume was stored as the upload.
            questions: (job.questions as unknown as FormQuestion[]).map((question) => (question.category === "resume" && question.type !== "file" && question.label.length > 45 ? { ...question, category: classifyQuestion(question.label, question.type) } : question)),
            formSource: job.formSource as ResolvedJob["formSource"],
            company: job.company,
            location: job.location,
            notes: job.resolutionNotes || [],
          }
        : null;
    const prepared = await prepareApplication({
      job: { title: job.title, company: job.company, location: job.location, url: job.url, applyUrl: job.applyUrl, descriptionText: job.descriptionText },
      profile,
      preferences,
      memory,
      // A job picked in My jobs is matched where it is, not where the last search looked.
      targetLocation: (job.leadId && job.location) || filters.location || "Australia",
      resolved: cached,
      signal: AbortSignal.timeout(args.deadlineAt ? Math.max(30_000, Math.min(200_000, args.deadlineAt - Date.now())) : 200_000),
    });
    const missing = countMissing(prepared.answers);
    const stage = missing ? "needs_input" : "prepared";
    const applyUrl = prepared.resolved.applyUrl || job.applyUrl;
    // The resume is fixed now, so what the applicant approves is what the employer gets even if the profile changes later.
    const { note: resumeNote, ...resume } = await lockResume(args.userId, filters.resumeDocumentId, profile);
    if (resumeNote) prepared.warnings.unshift(resumeNote);
    const payloadHash = hashApplicationPayload({ answers: prepared.answers, coverLetter: prepared.coverLetter, applyUrl, resumeHash: resume.resumeHash });

    // The account or the job may have been deleted while the letter was being written. Nothing is stored for it then.
    const held = await AutoApplyJobCandidateModel.updateOne({ _id: job._id, status: "preparing" }, { $set: { preparingStartedAt: new Date() } });
    if (!held.matchedCount) return "missing";
    await AutoApplyApplicationDraftModel.findOneAndUpdate(
      { sessionId: job.sessionId, jobCandidateId: job._id },
      {
        $set: {
          userId: args.userId,
          sessionId: job.sessionId,
          jobCandidateId: job._id,
          coverLetterText: prepared.coverLetter,
          employerQuestions: prepared.resolved.questions,
          answers: prepared.answers,
          uncertaintyFlags: prepared.answers.filter((answer) => answer.needsInput || answer.confidence < 0.6).map((answer) => answer.questionId),
          generatedApplicationSummary: `${job.title} at ${prepared.resolved.company || job.company}. ${job.fitReasons[0] || ""}`.trim(),
          riskNotes: prepared.warnings,
          letterClaims: prepared.letterClaims,
          finalReviewStatus: missing ? "needs_input" : "ready",
          applyUrl,
          ...resume,
          formSource: prepared.resolved.formSource,
          payloadHash,
          generatedBy: prepared.generatedBy,
          preparedAt: new Date(),
          approvedAt: null,
        },
      },
      { upsert: true, new: true },
    );
    await AutoApplyJobCandidateModel.updateOne(
      { _id: job._id },
      {
        $set: {
          status: stage,
          applyUrl,
          company: prepared.resolved.company || job.company,
          descriptionText: (prepared.resolved.descriptionText || job.descriptionText).slice(0, 20000),
          ats: { provider: prepared.resolved.ats.provider, board: prepared.resolved.ats.board, jobId: prepared.resolved.ats.jobId, matchedBy: prepared.resolved.ats.matchedBy, confidence: prepared.resolved.ats.confidence },
          formSource: prepared.resolved.formSource,
          questions: prepared.resolved.questions,
          resolutionNotes: prepared.resolved.notes,
          preparingStartedAt: null,
        },
        $push: { stageHistory: { stage, at: new Date(), note: missing ? `${missing} answers need you` : "Application pack ready" } },
      },
    );
    await AutoApplySessionModel.updateOne({ _id: job.sessionId }, { $set: { currentJobCandidateId: job._id } });
    await logAutoApplyEvent({
      userId: args.userId,
      sessionId,
      jobCandidateId: job._id.toString(),
      type: stage === "prepared" ? "draft_ready" : "needs_input",
      message: stage === "prepared" ? `Application ready: ${job.title} at ${prepared.resolved.company || job.company}.` : `${job.title}: ${missing} answers need your input.`,
    });
    return stage;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Preparation failed.";
    const failed = await AutoApplyJobCandidateModel.updateOne(
      { _id: job._id },
      { $set: { status: "failed", lastError: message, preparingStartedAt: null }, $push: { stageHistory: { stage: "failed", at: new Date(), note: message } } },
    );
    if (failed.matchedCount) await logAutoApplyEvent({ userId: args.userId, sessionId, jobCandidateId: job._id.toString(), type: "prepare_failed", message: `${job.title}: ${message}` });
    return "failed";
  }
}

/**
 * Re-applies standing answers (preferences, remembered answers, profile) to drafts that still have unanswered
 * questions. No model calls: only deterministic answers are filled, so this is instant and safe to repeat.
 */
export async function refreshStandingAnswers(args: { sessionId: string; userId: string }) {
  const { profile, storedPreferences, memory } = await loadUserContext(args.userId);
  const session = await AutoApplySessionModel.findOne({ _id: args.sessionId, userId: args.userId }).lean();
  const preferences = mergePreferences(storedPreferences, session?.preferences as Partial<ApplicantPreferences>);
  const contact = candidateContact(profile, preferences);
  const jobs = await AutoApplyJobCandidateModel.find({ sessionId: args.sessionId, userId: args.userId, status: { $in: ["needs_input", "prepared"] } });
  let updated = 0;
  for (const job of jobs) {
    const draft = await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: job._id, userId: args.userId });
    if (!draft) continue;
    const questions = (draft.employerQuestions || []) as unknown as FormQuestion[];
    const byId = new Map(questions.map((question) => [question.id, question]));
    let changed = false;
    const next = ((draft.answers || []) as unknown as DraftAnswer[]).map((answer) => {
      if (!answer.needsInput && answer.value) return answer;
      const question = byId.get(answer.questionId);
      if (!question) return answer;
      const filled = answerDeterministically({ question, profile: contact, preferences, memory, company: job.company });
      if (filled && filled.value && !filled.needsInput) {
        changed = true;
        return filled;
      }
      return answer;
    });
    if (!changed) continue;
    const missing = countMissing(next);
    const stage = missing ? "needs_input" : "prepared";
    // Only the draft that was read, and only while nobody has approved it: an approval covers exactly the answers the person saw.
    const written = await AutoApplyApplicationDraftModel.updateOne({ _id: draft._id, payloadHash: draft.payloadHash, approvedAt: null }, {
      $set: {
        answers: next,
        finalReviewStatus: missing ? "needs_input" : "ready",
        payloadHash: hashApplicationPayload({ answers: next, coverLetter: draft.coverLetterText, applyUrl: draft.applyUrl, resumeHash: draft.resumeHash }),
      },
    });
    if (!written.matchedCount) continue;
    if (job.status !== stage) {
      await AutoApplyJobCandidateModel.updateOne({ _id: job._id, status: job.status }, { $set: { status: stage }, $push: { stageHistory: { stage, at: new Date(), note: "Standing answers applied" } } });
    }
    updated += 1;
  }
  if (updated) {
    await logAutoApplyEvent({ userId: args.userId, sessionId: args.sessionId, type: "answers_refreshed", message: `Added your usual answers to ${updated} application${updated === 1 ? "" : "s"}.` });
    await autoApproveReady({ sessionId: args.sessionId, userId: args.userId }).catch(() => undefined);
  }
  return updated;
}

export function answersFromDraft(draft: { answers?: unknown } | null): DraftAnswer[] {
  return Array.isArray(draft?.answers) ? (draft!.answers as DraftAnswer[]) : [];
}

export { normalizeStage, isJobBoardUrl };
