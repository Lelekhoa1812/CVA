import { createHash } from "node:crypto";
import { isValidObjectId, Types } from "mongoose";
import { z } from "zod";
import { crawlJobDescription } from "@/lib/auto-apply/jd";
import { connectToDatabase } from "@/lib/db";
import { isPublicHttpUrl } from "@/lib/net/public-url";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { JobLeadModel } from "@/lib/models/JobLead";
import { normalizeStage, stageRank } from "@/lib/auto-apply/state";
import { postingKey } from "@/lib/auto-apply/submission-ledger";

export const TRACK_STAGES = ["saved", "applied", "interview", "offer", "rejected", "withdrawn"] as const;
export type TrackStage = (typeof TRACK_STAGES)[number];

const text = (max: number) => z.string().trim().max(max).default("");
const link = z.string().trim().max(2_000).refine((value) => !value || /^https?:\/\//i.test(value), "Use a web address that starts with https://").default("");
export const newJobSchema = z.object({
  leadKey: text(400),
  title: z.string({ error: "Add the job title." }).trim().min(1, "Add the job title.").max(200),
  company: text(200),
  location: text(200),
  url: link,
  applyUrl: link,
  source: text(60),
  snippet: text(2_000),
  description: text(40_000),
  salary: text(120),
  stage: z.enum(TRACK_STAGES).default("saved"),
});
export type NewJob = z.input<typeof newJobSchema>;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => { const date = new Date(`${value}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) && Math.abs(date.getTime() - Date.now()) < 5 * 365 * 86_400_000; }, "Choose a date within five years of today.").nullable();
const INTERVIEW_ERROR = "Choose an interview date and time within two years of today.";
const LINK_ERROR = "Add the full web address of the advert or the form, starting with https://.";
const amount = z.number().min(0).max(5_000_000);
const offerSchema = z.object({ salary: amount, includesSuper: z.boolean(), superRate: z.number().min(0).max(40), bonus: amount, extras: amount, leaveDays: z.number().min(0).max(120), hours: z.number().min(1).max(100), note: z.string().trim().max(1_000) });
const sentChoice = z.union([z.object({ documentId: z.string().max(40) }).strict(), z.object({ name: z.string().trim().min(1).max(200) }).strict()]).nullable();
export const jobPatchSchema = z.object({
  offer: offerSchema.nullable(),
  sentResume: sentChoice,
  sentLetter: sentChoice,
  stage: z.enum(TRACK_STAGES),
  notes: z.string().max(10_000),
  followUpOn: day,
  /** An exact moment with its offset: "2 pm" alone would mean a different hour on the server and in a calendar. */
  interviewAt: z.iso.datetime({ offset: true, error: INTERVIEW_ERROR }).refine((value) => Math.abs(new Date(value).getTime() - Date.now()) < 2 * 365 * 86_400_000, INTERVIEW_ERROR).nullable(),
  applicationUrl: z.string().trim().max(2_000, LINK_ERROR).refine((value) => isPublicHttpUrl(value), LINK_ERROR),
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().max(200),
  location: z.string().trim().max(200),
  description: z.string().trim().max(40_000),
}).partial().strict();

const LIST_FIELDS = "title company location source listingUrl applicationUrl postedText salaryText fitScore recommendation liveStatus track createdAt updatedAt";

export async function listTracked(userId: string) {
  await connectToDatabase();
  const jobs = await JobLeadModel.find({ userId, "track.stage": { $in: TRACK_STAGES } }).select(LIST_FIELDS).sort({ "track.updatedAt": -1 }).limit(1_000).lean();
  const applications = await applicationsFor(userId, jobs.map((job) => job._id));
  return jobs.map((job) => ({ ...job, application: applications.get(String(job._id)) || null }));
}

const APPLICATION_FIELDS = "leadId sessionId status agent.status agent.running agent.waiting";
/** Where Auto Apply is up to with these jobs. The one furthest along speaks for a job that is in more than one search. */
export async function applicationsFor(userId: string, leadIds: Types.ObjectId[]) {
  const rows = leadIds.length ? await AutoApplyJobCandidateModel.find({ userId, leadId: { $in: leadIds } }).select(APPLICATION_FIELDS).lean() : [];
  rows.sort((a, b) => stageRank(a.status) - stageRank(b.status));
  return new Map(rows.map((row) => [String(row.leadId), { sessionId: String(row.sessionId), jobId: String(row._id), status: normalizeStage(row.status), unsure: row.agent?.status === "uncertain", waiting: Boolean(row.agent?.waiting), running: Boolean(row.agent?.running) }]));
}

/** Search results the person has not chosen to track, newest first. */
export async function listFound(userId: string) {
  await connectToDatabase();
  return JobLeadModel.find({ userId, "track.stage": { $exists: false } }).select(LIST_FIELDS).sort({ updatedAt: -1 }).limit(200).lean();
}

const HISTORY_PAGE_SIZE = 50;
export type JobHistoryScope = "tracked" | "offers";
export class InvalidHistoryCursor extends Error {}

export async function listJobHistory(userId: string, scope: JobHistoryScope, cursor?: string) {
  await connectToDatabase();
  let before: { updatedAt: Date | null; id: Types.ObjectId } | null = null;
  if (cursor) {
    try {
      if (cursor.length > 256) throw new Error();
      const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (!value || typeof value !== "object") throw new Error();
      const data = value as Record<string, unknown>;
      if (typeof data.id !== "string" || !/^[a-f0-9]{24}$/.test(data.id)) throw new Error();
      if (data.updatedAt !== null && typeof data.updatedAt !== "string") throw new Error();
      const updatedAt = data.updatedAt === null ? null : new Date(data.updatedAt as string);
      if (updatedAt && (Number.isNaN(updatedAt.getTime()) || updatedAt.toISOString() !== data.updatedAt)) throw new Error();
      before = { updatedAt, id: new Types.ObjectId(data.id) };
    } catch {
      throw new InvalidHistoryCursor();
    }
  }
  const query: Record<string, unknown> = { userId, "track.stage": scope === "offers" ? "offer" : { $in: TRACK_STAGES } };
  if (before) {
    query.$or = before.updatedAt
      ? [{ "track.updatedAt": { $lt: before.updatedAt } }, { "track.updatedAt": before.updatedAt, _id: { $lt: before.id } }, { "track.updatedAt": null }]
      : [{ "track.updatedAt": null, _id: { $lt: before.id } }];
  }
  const rows = await JobLeadModel.find(query).select(LIST_FIELDS).sort({ "track.updatedAt": -1, _id: -1 }).limit(HISTORY_PAGE_SIZE + 1).lean();
  const jobs = rows.slice(0, HISTORY_PAGE_SIZE);
  const applications = await applicationsFor(userId, jobs.map((job) => job._id));
  const last = jobs.at(-1);
  const nextCursor = rows.length > HISTORY_PAGE_SIZE && last
    ? Buffer.from(JSON.stringify({ updatedAt: last.track?.updatedAt?.toISOString() ?? null, id: String(last._id) })).toString("base64url")
    : null;
  return { jobs: jobs.map((job) => ({ ...job, application: applications.get(String(job._id)) || null })), nextCursor };
}

/** Owner-scoped, whether the job is tracked or only a search result. */
export async function findJob(userId: string, id: string) {
  if (!isValidObjectId(id)) return null;
  await connectToDatabase();
  return JobLeadModel.findOne({ _id: id, userId });
}

/** A search result holds only a snippet, so the full advert is read once, when something needs it, and kept. */
export async function withFullDescription(job: NonNullable<Awaited<ReturnType<typeof findJob>>>, signal?: AbortSignal) {
  const have = job.canonicalJobDescription || "";
  if (have.length >= 300) return have;
  const limit = AbortSignal.timeout(20_000);
  const read = await crawlJobDescription({ description: have, urls: [job.applicationUrl, job.listingUrl], signal: signal ? AbortSignal.any([signal, limit]) : limit });
  if (read.text.length <= have.length) return have;
  job.canonicalJobDescription = read.text;
  await job.updateOne({ $set: { canonicalJobDescription: read.text } });
  return read.text;
}

const today = () => new Date();
/** A calendar day where the app's people are: at 9 am in Sydney the date in UTC is still yesterday's. */
const followUp = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });

/** The changes a move to a stage makes. Applying suggests a follow-up a week later, and a finished job drops its reminder. */
export function stageChange(stage: TrackStage, current?: { stage?: string | null; appliedAt?: Date | null; followUpOn?: string | null } | null) {
  const set: Record<string, unknown> = { "track.stage": stage, "track.updatedAt": today() };
  if (stage === "applied" && !current?.appliedAt) {
    set["track.appliedAt"] = today();
    if (!current?.followUpOn) set["track.followUpOn"] = followUp(7);
  }
  if (["offer", "rejected", "withdrawn"].includes(stage)) set["track.followUpOn"] = null;
  return { $set: set, ...(current?.stage === stage ? {} : { $push: { "track.history": { stage, at: today() } } }) };
}

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Finds stored links to these postings by address. It is only a first cut: `postingKey` decides whether two links are the same posting. */
export function linkPattern(links: string[]) {
  const paths = [...new Set(links.filter(Boolean).map((href) => { const url = new URL(href); return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`; }))];
  return new RegExp(`^https?://(?:www\\.)?(?:${paths.map(escaped).join("|")})`, "i");
}
/** The same posting under another key: a search result is stored under the board's own id, a job added by link under its address. */
async function samePosting(userId: string, job: { url: string; applyUrl: string }) {
  if (!job.url && !job.applyUrl) return null;
  const wanted = postingKey({ applyUrl: job.applyUrl, url: job.url });
  const starts = linkPattern([job.url, job.applyUrl]);
  const rows = await JobLeadModel.find({ userId, $or: [{ listingUrl: starts }, { applicationUrl: starts }] }).select("dedupeKey listingUrl applicationUrl track.stage").limit(50).lean();
  const same = rows.filter((row) => [{ applyUrl: row.applicationUrl }, { url: row.listingUrl }].some((entry) => postingKey(entry) === wanted));
  return (same.find((row) => row.track?.stage) || same[0])?.dedupeKey || null;
}

/** Tracks a job. The same posting is never added twice, and tracking one again never moves it backwards. */
export async function trackJob(userId: string, input: NewJob, options: { moveStage?: boolean } = {}) {
  const job = newJobSchema.parse(input);
  await connectToDatabase();
  let key = job.leadKey || (job.url || job.applyUrl ? `link:${postingKey({ applyUrl: job.applyUrl, url: job.url })}` : `manual:${createHash("sha1").update(`${job.company}|${job.title}|${job.location}`.toLowerCase()).digest("hex")}`);
  let existing = await JobLeadModel.findOne({ userId, dedupeKey: key }).select("track canonicalJobDescription").lean();
  if (!existing?.track?.stage) {
    const other = await samePosting(userId, job);
    if (other && other !== key) {
      key = other;
      existing = await JobLeadModel.findOne({ userId, dedupeKey: key }).select("track canonicalJobDescription").lean();
    }
  }
  const wasTracked = Boolean(existing?.track?.stage);
  const longer = job.description.length > (existing?.canonicalJobDescription || "").length ? { canonicalJobDescription: job.description } : {};
  // Hearing that an application was sent never takes a job back from a later step.
  const later = job.stage === "applied" && ["interview", "offer", "rejected"].includes(existing?.track?.stage || "");
  const change = later ? null : !wasTracked || options.moveStage ? stageChange(job.stage, existing?.track) : null;
  const stored = await JobLeadModel.findOneAndUpdate(
    { userId, dedupeKey: key },
    {
      $setOnInsert: { source: job.source || "manual", title: job.title, company: job.company, location: job.location, listingUrl: job.url, applicationUrl: job.applyUrl || job.url, snippet: job.snippet, salaryText: job.salary, lifecycleState: "tracked" },
      ...(Object.keys(longer).length ? { $set: longer } : {}),
    },
    { upsert: true, returnDocument: "after" },
  );
  if (!change) return { job: stored, already: wasTracked };
  // The move happens only from the stage that was read, so the same click sent several times is recorded once.
  const moved = await JobLeadModel.findOneAndUpdate({ userId, dedupeKey: key, "track.stage": existing?.track?.stage ?? { $exists: false } }, change, { returnDocument: "after" });
  return moved ? { job: moved, already: wasTracked } : { job: await JobLeadModel.findOne({ userId, dedupeKey: key }), already: true };
}

type AppliedJob = { leadId?: Types.ObjectId | null; title?: string | null; company?: string | null; url?: string | null; applyUrl?: string | null; dedupeKey?: string | null };
/** "Applied" was undone in Auto Apply, so the tracker goes back to the step before it. A step the person set since then stays. */
export async function untrackApplied(userId: string, job: AppliedJob) {
  await connectToDatabase();
  const link = job.url || job.applyUrl ? { url: job.url || "", applyUrl: job.applyUrl || "" } : null;
  const keys = [job.dedupeKey, link ? `link:${postingKey(link)}` : "", link ? await samePosting(userId, link) : ""].filter((key): key is string => Boolean(key));
  const applied = (which: object) => JobLeadModel.findOne({ userId, ...which, "track.stage": "applied" }).select("track").lean();
  const lead = (job.leadId ? await applied({ _id: job.leadId }) : null) || (await applied({ dedupeKey: { $in: keys } }));
  if (!lead) return;
  const history = (lead.track?.history || []) as Array<{ stage?: string | null }>;
  const before = history.slice(0, -1).reverse().find((entry) => entry.stage && entry.stage !== "applied")?.stage || "saved";
  await JobLeadModel.updateOne({ _id: lead._id, "track.stage": "applied" }, { $set: { "track.stage": before, "track.appliedAt": null, "track.followUpOn": null, "track.updatedAt": today() }, $unset: { "track.resume": "" }, $push: { "track.history": { stage: before, at: today() } } });
}

/** Auto Apply reports what it did, so the tracker shows every application without anyone typing it in. */
export async function trackApplied(userId: string, job: { _id?: Types.ObjectId; leadId?: Types.ObjectId | null; title?: string | null; company?: string | null; location?: string | null; url?: string | null; applyUrl?: string | null; descriptionText?: string | null; dedupeKey?: string | null }) {
  const linked = job.leadId ? await JobLeadModel.findOne({ _id: job.leadId, userId }).select("dedupeKey").lean() : null;
  const known = linked || (job.dedupeKey ? await JobLeadModel.findOne({ userId, dedupeKey: job.dedupeKey }).select("dedupeKey").lean() : null);
  const tracked = await trackJob(
    userId,
    { leadKey: known?.dedupeKey || "", title: job.title || "Untitled role", company: job.company || "", location: job.location || "", url: job.url || "", applyUrl: job.applyUrl || "", description: (job.descriptionText || "").slice(0, 40_000), source: "auto_apply", stage: "applied" },
    { moveStage: true },
  ).catch((error) => console.warn("tracker could not record an application", error instanceof Error ? error.name : "error"));
  if (!tracked?.job || !job._id) return;
  // Best effort: the tracker already shows the application, this only adds which resume went out.
  await (async () => {
    const draft = await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: job._id, userId }).select("resumeName resumeHash").lean();
    await Promise.all([
      AutoApplyJobCandidateModel.updateOne({ _id: job._id, userId }, { $set: { leadId: tracked.job!._id } }),
      draft?.resumeHash ? JobLeadModel.updateOne({ _id: tracked.job!._id, userId, "track.stage": { $exists: true } }, { $set: { "track.resume": { name: draft.resumeName, hash: draft.resumeHash } } }) : null,
    ]);
  })().catch((error) => console.warn("tracker could not record the resume", error instanceof Error ? error.name : "error"));
}
