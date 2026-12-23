// Motivation vs Logic:
// Motivation: nothing was saved before the agent pressed Submit. If the process died after the click, the ten-minute claim expired and the same
// application could be sent again; the same posting found in a later session could be too.
// Logic: claim the posting in a uniquely indexed ledger just before the click. The click happens only when this run holds the claim. Afterwards the
// claim becomes "submitted" or "uncertain", and is released only when the employer's form itself refused the answers. A person can release an
// uncertain one after checking; no flag or retry can.
import { randomUUID } from "node:crypto";
import type { Types } from "mongoose";
import { ApplicationSubmissionModel } from "@/lib/models/ApplicationSubmission";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { JobLeadModel } from "@/lib/models/JobLead";
import { detectAts, safeHttpUrl } from "./ats";

const TRACKING = /^(utm_|gh_src$|gclid$|fbclid$|lever-(source|origin)|trk)/i;
/** Usually where the visitor came from ("ref=linkedin"), but on some sites the job's own number ("ref=1001"). */
const MAYBE_TRACKING = /^(ref|referrer|source|src|from|sid)$/i;
const words = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The posting's own identity: the ATS id when the link has one, otherwise the link without tracking parameters. */
export function postingKey(job: { applyUrl?: string | null; url?: string | null; company?: string | null; title?: string | null }) {
  const href = safeHttpUrl(job.applyUrl) || safeHttpUrl(job.url);
  const ats = detectAts(href);
  // Greenhouse numbers are unique across employers, and a link on the employer's own site does not name the board.
  if (ats.jobId && ats.provider === "greenhouse") return `greenhouse::${ats.jobId.toLowerCase()}`;
  if (ats.jobId && ats.provider !== "unknown") return `${ats.provider}:${ats.board.toLowerCase()}:${ats.jobId.toLowerCase()}`;
  if (href) {
    const url = new URL(href);
    const query = [...url.searchParams].filter(([name, value]) => !TRACKING.test(name) && !(MAYBE_TRACKING.test(name) && !/\d/.test(value))).sort(([a], [b]) => a.localeCompare(b));
    return `url:${url.hostname.replace(/^www\./, "").toLowerCase()}${url.pathname.replace(/\/+$/, "").replace(/\/apply$/i, "")}${query.length ? `?${new URLSearchParams(query)}` : ""}${/^#!?\//.test(url.hash) ? url.hash.replace(/\/apply\/?$/i, "") : ""}`;
  }
  return `role:${similarKey(job)}`;
}

/** Finds a posting's record, including Greenhouse ones saved with the board's name in the key. */
function sameKey(job: Parameters<typeof postingKey>[0]) {
  const key = postingKey(job);
  const id = key.match(/^greenhouse::(\w+)$/)?.[1];
  return id ? { postingKey: { $regex: `^greenhouse:[^:]*:${id}$` } } : { postingKey: key };
}

export function similarKey(job: { company?: string | null; title?: string | null }) {
  const company = words(job.company || "");
  const title = words(job.title || "");
  return company && title ? `${company}|${title}` : "";
}

type Job = { _id: Types.ObjectId; applyUrl?: string | null; url?: string | null; company?: string | null; title?: string | null };
export type Claim = { ok: true; attemptId: string } | { ok: false; reason: string };

const REASONS = {
  submitted: "You have already applied for this role.",
  uncertain: "An earlier attempt pressed Submit for this role without seeing a confirmation. Check your email or the employer's site, then tell CV Assistant what you found.",
};
const reasonFor = (state: string) => (state === "submitted" ? REASONS.submitted : REASONS.uncertain);

const elsewhere = (job: Job) => `You already have an application for ${job.title} at ${job.company} through another link. Open the form yourself if this is a different role.`;
/** Jobs the person says they have applied for, however they applied. */
const appliedLeads = (userId: string) => JobLeadModel.find({ userId, $or: [{ "track.stage": { $in: ["applied", "interview", "offer", "rejected"] } }, { "track.stage": "withdrawn", "track.appliedAt": { $ne: null } }] }).select("listingUrl applicationUrl title company").lean();
const leadKeys = (lead: { listingUrl?: string; applicationUrl?: string }) => [lead.applicationUrl, lead.listingUrl].filter(Boolean).map((url) => postingKey({ url }));

export async function priorSubmission(userId: string, job: Job) {
  const exact = await ApplicationSubmissionModel.findOne({ userId, ...sameKey(job) }).lean();
  if (exact) return { state: exact.state, reason: reasonFor(exact.state), exact: true };
  const similar = similarKey(job);
  const other = similar ? await ApplicationSubmissionModel.findOne({ userId, similarKey: similar }).lean() : null;
  if (other) return { state: other.state, reason: elsewhere(job), exact: false };
  // An application sent outside Auto Apply is known only from My jobs, and counts just as much.
  const leads = await appliedLeads(userId);
  const keys = [job.applyUrl, job.url].filter(Boolean).map((url) => postingKey({ url }));
  if (leads.some((lead) => leadKeys(lead).some((key) => keys.includes(key)))) return { state: "submitted", reason: "My jobs says you have already applied for this role.", exact: true };
  return similar && leads.some((lead) => similarKey(lead) === similar) ? { state: "submitted", reason: elsewhere(job), exact: false } : null;
}

/** Postings that were applied for, or have an application under way in another search, so autopilot does not write a second one. */
export async function takenPostings(userId: string, sessionId: string) {
  const [sent, leads, active] = await Promise.all([
    ApplicationSubmissionModel.find({ userId }).select("postingKey").lean(),
    appliedLeads(userId),
    AutoApplyJobCandidateModel.find({ userId, sessionId: { $ne: sessionId }, status: { $in: ["selected", "preparing", "needs_input", "prepared", "approved", "applied"] } }).select("applyUrl url").lean(),
  ]);
  return new Set([...sent.map((row) => row.postingKey.replace(/^greenhouse:[^:]*:/, "greenhouse::")), ...leads.flatMap(leadKeys), ...active.flatMap((job) => [job.applyUrl, job.url].filter(Boolean).map((url) => postingKey({ url })))]);
}

/** Takes the posting for this run. Exactly one caller can hold it, however many try at once. */
export async function claimSubmission(args: { userId: string; job: Job; payloadHash: string }): Promise<Claim> {
  // The unique index is the guarantee, so it must exist before the first claim.
  await ApplicationSubmissionModel.init();
  const prior = await priorSubmission(args.userId, args.job);
  if (prior) return { ok: false, reason: prior.reason };
  const attemptId = randomUUID();
  try {
    await ApplicationSubmissionModel.create({
      userId: args.userId, postingKey: postingKey(args.job), similarKey: similarKey(args.job), jobCandidateId: args.job._id, title: args.job.title || "", company: args.job.company || "",
      state: "intent", by: "agent", attemptId, payloadHash: args.payloadHash, url: args.job.applyUrl || args.job.url || "",
    });
    return { ok: true, attemptId };
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return { ok: false, reason: REASONS.uncertain };
    throw error;
  }
}

export async function settleSubmission(userId: string, attemptId: string, outcome: { state: "submitted" | "uncertain"; confirmation?: string; url?: string } | { state: "not_sent" }) {
  if (outcome.state === "not_sent") return void (await ApplicationSubmissionModel.deleteOne({ userId, attemptId, state: "intent" }));
  await ApplicationSubmissionModel.updateOne({ userId, attemptId }, { $set: { state: outcome.state, confirmation: outcome.confirmation || "", ...(outcome.url ? { url: outcome.url } : {}) } });
}

/** The applicant says they sent it (or, after an uncertain attempt, that it did arrive). */
export async function recordUserSubmission(userId: string, job: Job) {
  await ApplicationSubmissionModel.init();
  const known = await ApplicationSubmissionModel.findOne({ userId, ...sameKey(job) }).select("postingKey").lean();
  await ApplicationSubmissionModel.updateOne(
    { userId, postingKey: known?.postingKey || postingKey(job) },
    { $set: { state: "submitted" }, $setOnInsert: { by: "user", similarKey: similarKey(job), jobCandidateId: job._id, title: job.title || "", company: job.company || "", url: job.applyUrl || job.url || "" } },
    { upsert: true },
  );
}

/** The applicant checked and it was not sent, or undid their own "applied" mark. An application the employer's page confirmed is never released. */
export async function releaseSubmission(userId: string, job: Job) {
  const gone = await ApplicationSubmissionModel.deleteOne({ userId, ...sameKey(job), $or: [{ state: { $in: ["intent", "uncertain"] } }, { by: "user" }, { confirmation: "" }] });
  return gone.deletedCount > 0;
}
