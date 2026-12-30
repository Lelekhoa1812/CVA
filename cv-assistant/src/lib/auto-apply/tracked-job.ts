// Motivation vs Logic:
// Motivation: only jobs that Auto Apply found itself could be applied for. A job the person tracked or pasted had to be done by hand.
// Logic: "Apply for me" puts that one job into Auto Apply and stops there. If a search already holds the posting, its application is used, so one job
// never has two. Otherwise the job gets a session of its own. Preparing, approving and sending are the engine's usual steps, and the submission ledger
// still has the last word before anything is sent.
import type { HydratedDocument } from "mongoose";
import { classifyLeadLiveness, mainContentOf } from "@/lib/career/liveness";
import { findJob, linkPattern, stageChange, withFullDescription } from "@/lib/jobs/tracker";
import { AutoApplyJobCandidateModel, type AutoApplyJobCandidate } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import type { Profile } from "@/lib/models/User";
import { isPublicHttpUrl } from "@/lib/net/public-url";
import { autoApproveReady } from "./approval";
import { fetchText, htmlToText } from "./ats-clients";
import { detectAts } from "./ats";
import { buildCandidateSummary, hasUsableProfile } from "./candidate";
import { claimRun, preparePending, prepareJobById, startHeartbeat } from "./engine";
import { scoreJobsWithLlm } from "./fit";
import { createSessionWithSnapshot, logAutoApplyEvent } from "./persistence";
import { ownedResumeId } from "./resume-choice";
import { candidateLevel, seniorityPenalty } from "./seniority";
import { PREPARE_LOCK_MS, stageRank } from "./state";
import { postingKey, priorSubmission } from "./submission-ledger";
import { autoApplyFiltersSchema, defaultAutoApplyFilters } from "./types";
import { loadUserContext } from "./user-context";

type Lead = NonNullable<Awaited<ReturnType<typeof findJob>>>;
type Candidate = HydratedDocument<AutoApplyJobCandidate>;
export type ApplyRefusal = "no_link" | "applied" | "withdrawn" | "closed" | "profile";
export type ApplyStart =
  | { ok: true; sessionId: string; jobId: string; /** The writing itself, to be run after the response. */ work: (() => Promise<void>) | null }
  | { ok: false; code: ApplyRefusal; error: string };

const refuse = (code: ApplyRefusal, error: string): ApplyStart => ({ ok: false, code, error });
const isDuplicate = (error: unknown) => (error as { code?: number })?.code === 11000;
const usableLinks = (lead: Lead) => [lead.applicationUrl, lead.listingUrl].filter((url) => isPublicHttpUrl(url));

/** The application this person already has for the posting, in any search. The one furthest along wins. */
async function existingApplication(userId: string, lead: Lead, links: string[]): Promise<Candidate | null> {
  const keys = new Set(links.map((url) => postingKey({ url })));
  const greenhouse = links.map(detectAts).filter((ats) => ats.provider === "greenhouse" && ats.jobId).map((ats) => ats.jobId);
  const rows = await AutoApplyJobCandidateModel.find({
    userId,
    $or: [
      { leadId: lead._id }, { dedupeKey: lead.dedupeKey },
      ...(links.length ? [{ url: linkPattern(links) }, { applyUrl: linkPattern(links) }] : []),
      // An employer's own site and the Greenhouse page share only the job's number.
      ...(greenhouse.length ? [{ "ats.provider": "greenhouse", "ats.jobId": { $in: greenhouse } }] : []),
    ],
  }).select("-questions -descriptionText").limit(200);
  const same = rows.filter((row) => row.leadId?.equals(lead._id) || row.dedupeKey === lead.dedupeKey || [row.applyUrl, row.url].some((url) => url && keys.has(postingKey({ url }))));
  same.sort((a, b) => stageRank(b.status) - stageRank(a.status));
  for (const row of same) if (await AutoApplySessionModel.exists({ _id: row.sessionId, userId })) return row;
  return null;
}

/** Only a page that says so, or is gone, counts as closed. One that cannot be read proves nothing. */
async function looksClosed(url: string) {
  try {
    const page = await fetchText(url, { timeoutMs: 8_000 });
    const text = htmlToText(page.body.replace(/<(script|style|nav|header|footer|aside|noscript)[\s\S]*?<\/\1>/gi, " "));
    return classifyLeadLiveness({ bodyText: text, finalUrl: page.url, statusCode: page.status, ...mainContentOf(page.body) }).liveStatus === "expired";
  } catch {
    return false;
  }
}

/** A session for this job alone, with the settings the person used last: how much to do, and which resume to send. */
async function sessionFor(userId: string, lead: Lead) {
  // The unique index is what keeps two presses at once to one session, so it must exist first.
  await AutoApplySessionModel.init();
  const mine = () => AutoApplySessionModel.findOne({ userId, leadId: lead._id });
  const existing = await mine();
  if (existing) return existing;
  const last = await AutoApplySessionModel.findOne({ userId }).sort({ updatedAt: -1 }).select("mode filters").lean();
  const saved = autoApplyFiltersSchema.safeParse(last?.filters || {});
  const filters = saved.success ? saved.data : defaultAutoApplyFilters;
  try {
    return await createSessionWithSnapshot({
      userId, leadId: String(lead._id), mode: last?.mode || "ai_coaching", prompt: lead.title || "Untitled role",
      filters: { ...filters, resumeDocumentId: await ownedResumeId(userId, filters.resumeDocumentId) }, selectedGroundTruthIds: [], allowFullResumeContext: false,
    });
  } catch (error) {
    const other = isDuplicate(error) ? await mine() : null;
    if (!other) throw error;
    return other;
  }
}

async function addToSession(userId: string, lead: Lead, sessionId: unknown, links: string[]): Promise<Candidate> {
  const key = { sessionId, dedupeKey: lead.dedupeKey } as { sessionId: string; dedupeKey: string };
  const listing = lead.listingUrl && links.includes(lead.listingUrl) ? lead.listingUrl : links[0];
  const save = () => AutoApplyJobCandidateModel.findOneAndUpdate(key, {
    $setOnInsert: {
      userId, leadId: lead._id, source: lead.source, title: lead.title, company: lead.company, location: lead.location, url: listing, applyUrl: links[0],
      snippet: (lead.snippet || "").slice(0, 400), descriptionText: (lead.canonicalJobDescription || lead.snippet || "").slice(0, 20_000), postedAt: lead.postedText || "", discoveredVia: "tracker",
      status: "selected", stageHistory: [{ stage: "selected", at: new Date(), note: "Chosen in My jobs" }],
    },
  }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
  const stored = await save().catch((error) => { if (!isDuplicate(error)) throw error; return save(); });
  return stored as Candidate;
}

/** The whole advert, for the letter and the score. A search result often holds only its first lines. */
async function readAdvert(userId: string, lead: Lead, job: Candidate) {
  const description = (await withFullDescription(lead).catch(() => "")) || lead.snippet || "";
  if (description.length > (lead.snippet || "").length) await AutoApplyJobCandidateModel.updateOne({ _id: job._id, userId, formSource: { $in: ["", null] } } as object, { $set: { descriptionText: description.slice(0, 20_000) } });
  return description;
}

/** The same score a search gives, so "send on its own when the fit is 70" means the same here. Without one the application waits for approval. */
async function scoreJob(userId: string, lead: Lead, jobId: string, description: string, profile: Partial<Profile> | null) {
  try {
    const fit = (await scoreJobsWithLlm({ candidate: buildCandidateSummary(profile), targetRole: lead.title, jobs: [{ id: jobId, title: lead.title, company: lead.company, location: lead.location, description }], signal: AbortSignal.timeout(90_000) })).get(jobId);
    if (!fit) return;
    const level = seniorityPenalty(lead.title, candidateLevel((profile?.experiences || []).map((experience) => experience.role)));
    const gaps = level.note ? [level.note, ...fit.gaps] : fit.gaps;
    await AutoApplyJobCandidateModel.updateOne({ _id: jobId, userId }, { $set: { fitScore: Math.max(0, fit.score - level.penalty), fitVerdict: fit.verdict, scoredBy: "llm", fitReasons: fit.reasons, fitGaps: gaps, missingRequirements: gaps } });
  } catch (error) {
    console.warn("auto-apply could not score a tracked job", error instanceof Error ? error.name : "error");
  }
}

/** Starts, or goes back to, the application for one job in My jobs. Null when the job is not this person's. `anyway` is for an advert that only looked closed. */
export async function applyForTrackedJob(userId: string, leadId: string, options: { anyway?: boolean } = {}): Promise<ApplyStart | null> {
  const lead = await findJob(userId, leadId);
  if (!lead) return null;
  const links = usableLinks(lead);
  let job = await existingApplication(userId, lead, links);
  const underway = (row: Candidate) => ["needs_input", "prepared", "approved", "applied"].includes(row.status) || (row.status === "preparing" && Number(row.preparingStartedAt) > Date.now() - PREPARE_LOCK_MS);
  const track = async () => { if (!lead.track?.stage) await lead.model("JobLead").updateOne({ _id: lead._id, userId, "track.stage": { $exists: false } }, stageChange("saved")); };
  const link = (row: Candidate) => AutoApplyJobCandidateModel.updateOne({ _id: row._id, userId }, { $set: { leadId: lead._id } });
  if (job && underway(job)) {
    await Promise.all([track(), link(job)]);
    return { ok: true, sessionId: String(job.sessionId), jobId: String(job._id), work: null };
  }

  if (!links.length) return refuse("no_link", "This job has no link to apply through, so we cannot apply for you. Add the link, or tailor your resume and write a letter to send yourself.");
  const stage = lead.track?.stage;
  if (stage === "withdrawn") return refuse("withdrawn", "You marked this job as withdrawn. Move it back to Saved if you want to apply.");
  if (stage && stage !== "saved") return refuse("applied", "You have already applied for this job, so we will not apply again. Move it back to Saved if that is wrong.");
  const prior = await priorSubmission(userId, { _id: lead._id, applyUrl: lead.applicationUrl, url: lead.listingUrl, title: lead.title, company: lead.company });
  if (prior) return refuse("applied", prior.reason);
  const { profile } = await loadUserContext(userId);
  if (!hasUsableProfile(profile)) return refuse("profile", "Add your experience to your profile first, so we have something true to write from.");
  if (!options.anyway && (await looksClosed(links[0]))) {
    await lead.model("JobLead").updateOne({ _id: lead._id, userId }, { $set: { liveStatus: "expired" } });
    return refuse("closed", "This advert looks closed. Open it to check. If it is still taking applications, choose Apply anyway.");
  }

  job ||= await addToSession(userId, lead, (await sessionFor(userId, lead))._id, links);
  const sessionId = String(job.sessionId);
  const jobId = String(job._id);
  await Promise.all([track(), link(job)]);
  // A role the search passed over, or one whose preparation died, is put back in the queue. One that has moved on meanwhile is left alone.
  await AutoApplyJobCandidateModel.updateOne(
    { _id: job._id, userId, $or: [{ status: { $in: ["discovered", "shortlisted", "skipped", "failed", "manual_apply_recommended"] } }, { status: "preparing", preparingStartedAt: { $lt: new Date(Date.now() - PREPARE_LOCK_MS) } }] } as object,
    { $set: { status: "selected", preparingStartedAt: null, lastError: "" }, $push: { stageHistory: { stage: "selected", at: new Date(), note: "Chosen in My jobs" } } },
  );
  const candidate = job;
  const score = (description: string) => (candidate.scoredBy === "llm" ? Promise.resolve() : scoreJob(userId, lead, jobId, description, profile));
  const runId = await claimRun(sessionId, userId);
  if (runId) {
    // Said before anything is written: a run found dead in "searching" would be carried on as a whole search.
    await AutoApplySessionModel.updateOne({ _id: sessionId, userId, "run.id": runId }, { $set: { "run.phase": "preparing", "run.message": "Preparing your application", status: "preparing" } });
    await logAutoApplyEvent({ userId, sessionId, jobCandidateId: jobId, type: "tracked_job_added", message: `Applying for ${lead.title}${lead.company ? ` at ${lead.company}` : ""}, from My jobs.` });
    return {
      ok: true, sessionId, jobId,
      work: async () => {
        const stop = startHeartbeat(sessionId, runId);
        try {
          await preparePending({ sessionId, userId, runId, only: jobId, scored: score(await readAdvert(userId, lead, candidate)) });
        } finally {
          stop();
        }
      },
    };
  }
  // Its own session is busy only because another press started it. A search that is still working carries on, and this job is prepared beside it.
  const own = await AutoApplySessionModel.exists({ _id: sessionId, userId, leadId: lead._id });
  return {
    ok: true, sessionId, jobId,
    work: own ? null : async () => {
      const description = await readAdvert(userId, lead, candidate);
      const [outcome] = await Promise.all([prepareJobById({ jobId, userId }), score(description)]);
      if (outcome === "prepared") await autoApproveReady({ sessionId, userId });
    },
  };
}
