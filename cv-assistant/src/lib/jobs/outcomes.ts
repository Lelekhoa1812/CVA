import { Types, type PipelineStage } from "mongoose";
import { ATS_LABELS, detectAts } from "@/lib/auto-apply/ats";
import { connectToDatabase } from "@/lib/db";
import { JobLeadModel } from "@/lib/models/JobLead";
import { SOURCE_LABELS, type SearchSource } from "@/lib/search/types";
import { ENOUGH_TO_JUDGE, type OutcomeRow, type Outcomes } from "./outcome-text";

type Counts = { applications: number; replies: number; interviews: number };
type Resume = Counts & { _id: { name: string; hash: string }; first: Date | null };
type Board = Counts & { _id: { source: string; host: string } };

const count = (field: string) => ({ $sum: { $cond: [field, 1, 0] } });
const COUNTS = { applications: { $sum: 1 }, replies: count("$replied"), interviews: count("$interviewed") };
const same = (left: string, right: string) => ({ $and: [{ $ne: [{ $ifNull: [left, ""] }, ""] }, { $eq: [left, right] }] });

/**
 * One small row for each job the person applied for. "Interviewed" comes from the current step, or from the history of a job that has ended, so a
 * step picked by mistake and put back does not count.
 *
 * A later step on its own is not proof of an application: typing an interview date on a Saved job moves it to Interview. So a job counts when it
 * is at Applied, or has an applied date, or Applied in its history, or an Auto Apply application that was sent for it. A job moved to Interview
 * directly, with none of that, is left out until the person marks it applied.
 */
const applied = (userId: Types.ObjectId): PipelineStage[] => [
  { $match: { userId, "track.stage": { $in: ["applied", "interview", "offer", "rejected", "withdrawn"] } } },
  { $lookup: {
    from: "autoapplyjobcandidates", as: "ledger", let: { id: "$_id" },
    pipeline: [{ $match: { $expr: { $eq: ["$leadId", "$$id"] }, userId, status: { $in: ["applied", "submitted"] } } }, { $limit: 1 }, { $project: { _id: 1 } }],
  } },
  { $match: { $or: [{ "track.stage": "applied" }, { "track.appliedAt": { $ne: null } }, { "track.history.stage": "applied" }, { ledger: { $ne: [] } }] } },
  { $project: { dedupeKey: 1, source: 1, listingUrl: 1, applicationUrl: 1, stage: "$track.stage", history: { $ifNull: ["$track.history.stage", []] }, appliedAt: "$track.appliedAt", resume: "$track.resume" } },
  { $set: { interviewed: { $or: [{ $in: ["$stage", ["interview", "offer"]] }, { $and: [{ $in: ["$stage", ["rejected", "withdrawn"]] }, { $gt: [{ $size: { $setIntersection: ["$history", ["interview", "offer"]] } }, 0] }] }] } } },
  { $set: { replied: { $or: ["$interviewed", { $eq: ["$stage", "rejected"] }, { $and: [{ $eq: ["$stage", "withdrawn"] }, { $in: ["rejected", "$history"] }] }] } } },
];

/** The resume that went out. Newer applications carry it; for older ones it is read from the Auto Apply application the job came from. */
const withResume = (userId: Types.ObjectId): PipelineStage[] => [
  { $lookup: {
    from: "autoapplyjobcandidates", as: "sent",
    let: { id: "$_id", key: "$dedupeKey", listing: "$listingUrl", form: "$applicationUrl", known: { $ifNull: ["$resume.hash", ""] } },
    pipeline: [
      // The part before the comparison is the same for every job, so the database works it out once.
      { $match: { userId, status: { $in: ["applied", "submitted"] } } },
      { $lookup: { from: "autoapplyapplicationdrafts", localField: "_id", foreignField: "jobCandidateId", as: "draft", pipeline: [{ $project: { _id: 0, resumeName: 1, resumeHash: 1 } }] } },
      { $project: { leadId: 1, dedupeKey: 1, url: 1, applyUrl: 1, appliedAt: 1, name: { $first: "$draft.resumeName" }, hash: { $first: "$draft.resumeHash" } } },
      { $match: { hash: { $nin: [null, ""] } } },
      { $match: { $expr: { $and: [{ $eq: ["$$known", ""] }, { $or: [{ $eq: ["$leadId", "$$id"] }, { $eq: ["$dedupeKey", "$$key"] }, same("$applyUrl", "$$form"), same("$url", "$$listing")] }] } } },
      { $sort: { appliedAt: -1 } }, { $limit: 1 }, { $project: { _id: 0, name: 1, hash: 1 } },
    ],
  } },
  { $set: { resume: { $ifNull: ["$resume", { $first: "$sent" }] } } },
];

const HOST = { $regexFind: { input: { $toLower: { $ifNull: [{ $cond: [{ $ne: ["$listingUrl", ""] }, "$listingUrl", "$applicationUrl"] }, ""] } }, regex: "^https?://(?:www\\.)?([^/:?#]+)" } };

function boardLabel({ source, host }: Board["_id"]) {
  if (source in SOURCE_LABELS) return SOURCE_LABELS[source as SearchSource];
  const known = Object.entries({ linkedin: "linkedin.", seek: "seek.", indeed: "indeed.", careerone: "careerone.", adzuna: "adzuna.", talent: "talent.com" }).find(([, part]) => `.${host}`.includes(`.${part}`));
  if (known) return SOURCE_LABELS[known[0] as SearchSource];
  const { provider } = detectAts(host ? `https://${host}/` : "");
  if (provider === "jobboard") return host;
  return host || (source && source !== "manual" && source in ATS_LABELS) ? "Employer's own site" : "Added without a link";
}

/** Listed by how many were sent, never by how well they did: a handful of replies does not show that one resume is better than another. */
function rows(entries: Array<Counts & { label: string; detail?: string }>): OutcomeRow[] {
  const merged = new Map<string, OutcomeRow>();
  for (const { label, detail = "", applications, replies, interviews } of entries) {
    const key = `${label}|${detail}`;
    const row = merged.get(key) || { label, detail, applications: 0, replies: 0, interviews: 0, tooFew: false };
    row.applications += applications;
    row.replies += replies;
    row.interviews += interviews;
    row.tooFew = row.applications < ENOUGH_TO_JUDGE;
    merged.set(key, row);
  }
  return [...merged.values()].sort((a, b) => b.applications - a.applications || a.label.localeCompare(b.label) || a.detail.localeCompare(b.detail));
}

export async function loadOutcomes(userId: string): Promise<Outcomes> {
  await connectToDatabase();
  const id = new Types.ObjectId(userId);
  const [result] = await JobLeadModel.aggregate<{ total: Counts[]; boards: Board[]; resumes: Resume[] }>([
    ...applied(id), ...withResume(id),
    { $facet: {
      total: [{ $group: { _id: null, ...COUNTS } }],
      boards: [{ $set: { host: HOST } }, { $group: { _id: { source: "$source", host: { $ifNull: [{ $first: "$host.captures" }, ""] } }, ...COUNTS } }],
      resumes: [{ $group: { _id: { name: { $ifNull: ["$resume.name", ""] }, hash: { $ifNull: ["$resume.hash", ""] } }, ...COUNTS, first: { $min: "$appliedAt" } } }],
    } },
  ] as PipelineStage[]);
  const none = { applications: 0, replies: 0, interviews: 0 };
  const known = result.resumes.filter((row) => row._id.hash);
  const day = (date: Date | null) => (date ? new Date(date).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" }) : "");
  // A resume that changed keeps its name, so its versions are told apart by when each was first sent.
  const versions = (name: string) => known.filter((row) => row._id.name === name).length;
  const { applications, replies, interviews } = result.total[0] || none;
  return {
    total: { applications, replies, interviews },
    boards: rows(result.boards.map((row) => ({ ...row, label: boardLabel(row._id) }))),
    resumes: rows(known.map((row) => ({ ...row, label: row._id.name || "Resume without a name", detail: versions(row._id.name) > 1 ? `Version first sent ${day(row.first) || "on an unknown date"}, ${row._id.hash.slice(0, 6)}` : "" }))),
    unknownResume: result.resumes.filter((row) => !row._id.hash).reduce((sum, row) => sum + row.applications, 0),
  };
}
