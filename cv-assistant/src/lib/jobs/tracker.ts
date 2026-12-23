import { createHash } from "node:crypto";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import { crawlJobDescription } from "@/lib/auto-apply/jd";
import { connectToDatabase } from "@/lib/db";
import { JobLeadModel } from "@/lib/models/JobLead";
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

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => { const date = new Date(`${value}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value); }).nullable();
export const jobPatchSchema = z.object({
  stage: z.enum(TRACK_STAGES),
  notes: z.string().max(10_000),
  followUpOn: day,
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().max(200),
  location: z.string().trim().max(200),
  description: z.string().trim().max(40_000),
}).partial().strict();

const LIST_FIELDS = "title company location source listingUrl applicationUrl postedText salaryText fitScore recommendation liveStatus track createdAt updatedAt";

export async function listTracked(userId: string) {
  await connectToDatabase();
  return JobLeadModel.find({ userId, "track.stage": { $in: TRACK_STAGES } }).select(LIST_FIELDS).sort({ "track.updatedAt": -1 }).limit(1_000).lean();
}

/** Search results the person has not chosen to track, newest first. */
export async function listFound(userId: string) {
  await connectToDatabase();
  return JobLeadModel.find({ userId, "track.stage": { $exists: false } }).select(LIST_FIELDS).sort({ updatedAt: -1 }).limit(200).lean();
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
/** The same posting under another key: a search result is stored under the board's own id, a job added by link under its address. */
async function samePosting(userId: string, job: { url: string; applyUrl: string }) {
  if (!job.url && !job.applyUrl) return null;
  const wanted = postingKey({ applyUrl: job.applyUrl, url: job.url });
  const paths = [...new Set([job.url, job.applyUrl].filter(Boolean).map((href) => { const url = new URL(href); return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`; }))];
  const starts = new RegExp(`^https?://(?:www\\.)?(?:${paths.map(escaped).join("|")})`, "i");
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

type AppliedJob = { title?: string | null; company?: string | null; url?: string | null; applyUrl?: string | null; dedupeKey?: string | null };
/** "Applied" was undone in Auto Apply, so the tracker goes back to the step before it. A step the person set since then stays. */
export async function untrackApplied(userId: string, job: AppliedJob) {
  await connectToDatabase();
  const link = job.url || job.applyUrl ? { url: job.url || "", applyUrl: job.applyUrl || "" } : null;
  const keys = [job.dedupeKey, link ? `link:${postingKey(link)}` : "", link ? await samePosting(userId, link) : ""].filter((key): key is string => Boolean(key));
  const lead = await JobLeadModel.findOne({ userId, dedupeKey: { $in: keys }, "track.stage": "applied" }).select("track").lean();
  if (!lead) return;
  const history = (lead.track?.history || []) as Array<{ stage?: string | null }>;
  const before = history.slice(0, -1).reverse().find((entry) => entry.stage && entry.stage !== "applied")?.stage || "saved";
  await JobLeadModel.updateOne({ _id: lead._id, "track.stage": "applied" }, { $set: { "track.stage": before, "track.appliedAt": null, "track.followUpOn": null, "track.updatedAt": today() }, $push: { "track.history": { stage: before, at: today() } } });
}

/** Auto Apply reports what it did, so the tracker shows every application without anyone typing it in. */
export async function trackApplied(userId: string, job: { title?: string | null; company?: string | null; location?: string | null; url?: string | null; applyUrl?: string | null; descriptionText?: string | null; dedupeKey?: string | null }) {
  const known = job.dedupeKey ? await JobLeadModel.exists({ userId, dedupeKey: job.dedupeKey }) : null;
  await trackJob(
    userId,
    { leadKey: known ? job.dedupeKey! : "", title: job.title || "Untitled role", company: job.company || "", location: job.location || "", url: job.url || "", applyUrl: job.applyUrl || "", description: (job.descriptionText || "").slice(0, 40_000), source: "auto_apply", stage: "applied" },
    { moveStage: true },
  ).catch((error) => console.warn("tracker could not record an application", error instanceof Error ? error.name : "error"));
}
