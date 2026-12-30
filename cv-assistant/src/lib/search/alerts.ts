import { createHash } from "node:crypto";
import { isValidObjectId, Types } from "mongoose";
import { recordSearchLead } from "@/lib/career/search-persistence";
import { connectToDatabase } from "@/lib/db";
import { JobLeadModel, type JobLead } from "@/lib/models/JobLead";
import { SearchCampaignModel } from "@/lib/models/SearchCampaign";
import { reportFailure } from "@/lib/report";
import { MAX_ALERTS, MAX_RESUMES, PAUSE_AFTER_DAYS } from "./alert-limits";
import { searchRequestSchema } from "./schema";
import { streamSearchJobs } from "./server/stream";
import { SEARCH_SOURCES, type JobSearchResult, type SearchRequest, type SearchSource } from "./types";

// Motivation vs Logic:
// Motivation: people had to run a saved search again by hand to learn about new jobs.
// Logic: the alert lives on the search it belongs to. Moving `checkedAt` forward is the claim, so a search is read once a day whoever asks and however
// often. A job is new when no earlier search of this person found it. It is stored as a search result, never in the tracker.
// A run has a time limit. Boards it cut off stay pending and are searched on the next pass, for at most MAX_RESUMES passes in a row,
// so a board that never answers cannot keep the search running every time.

const DAY_MS = 86_400_000;
const ONE_SEARCH_MS = 100_000;
const KEEP_NEW = 200;

type StoredQuery = { query: unknown };
export function readRequest(campaign: StoredQuery): SearchRequest | null {
  const { instructionExpansion, ...query } = campaign.query as Record<string, unknown>;
  const parsed = searchRequestSchema.safeParse(query);
  return parsed.success ? { ...parsed.data, instructionExpansion: (instructionExpansion as SearchRequest["instructionExpansion"]) ?? null } : null;
}
/** The same terms are the same search, whichever boards it was run on. */
export function searchKey({ jobTitle, location, filters, searchInstruction }: SearchRequest) {
  return createHash("sha256").update(JSON.stringify([jobTitle.toLowerCase(), location.toLowerCase(), filters, searchInstruction || ""])).digest("hex");
}

export type SavedSearch = { id: string; request: SearchRequest; totalResults: number; ranAt: Date; alert: { newCount: number; checkedAt: Date; quiet: string[] } | null };
const LIST_FIELDS = "query totalResults startedAt alert";

/** Earlier searches, newest first, one for each distinct set of terms. A search with an alert is always listed, so it can be switched off. */
export async function listSaved(userId: string): Promise<SavedSearch[]> {
  await connectToDatabase();
  const [recent, alerting] = await Promise.all([
    SearchCampaignModel.find({ userId }).select(LIST_FIELDS).sort({ startedAt: -1 }).limit(60).lean(),
    SearchCampaignModel.find({ userId, "alert.on": true }).select(LIST_FIELDS).sort({ startedAt: -1 }).lean(),
  ]);
  const alerts = new Map(alerting.map((row) => [row.alert!.key, row.alert!]));
  const seen = new Set<string>();
  let plain = 0;
  return [...recent, ...alerting].flatMap((campaign) => {
    const request = readRequest(campaign);
    if (!request) return [];
    const key = searchKey(request);
    if (seen.has(key)) return [];
    seen.add(key);
    const alert = alerts.get(key);
    if (!alert && ++plain > 6) return [];
    return [{ id: String(campaign._id), request: { ...request, instructionExpansion: null }, totalResults: campaign.totalResults, ranAt: campaign.startedAt, alert: alert ? { newCount: alert.newIds.length, checkedAt: alert.checkedAt, quiet: alert.quiet } : null }];
  });
}

export type AlertChange = "ok" | "missing" | "full";
export async function setAlert(userId: string, campaignId: string, on: boolean): Promise<AlertChange> {
  if (!isValidObjectId(campaignId)) return "missing";
  await connectToDatabase();
  const campaign = await SearchCampaignModel.findOne({ _id: campaignId, userId }).select("query startedAt").lean();
  const request = campaign && readRequest(campaign);
  if (!campaign || !request) return "missing";
  const key = searchKey(request);
  if (!on) {
    await SearchCampaignModel.updateMany({ userId, "alert.key": key }, { $unset: { alert: 1 } });
    return "ok";
  }
  const others = { userId, "alert.on": true, "alert.key": { $ne: key } };
  if (await SearchCampaignModel.exists({ userId, "alert.key": key })) return "ok";
  if ((await SearchCampaignModel.countDocuments(others)) >= MAX_ALERTS) return "full";
  const now = new Date();
  try {
    await SearchCampaignModel.updateOne({ _id: campaign._id, userId }, { $set: { alert: { on: true, key, checkedAt: campaign.startedAt, openedAt: now, newIds: [], shownIds: [], quiet: [] } } });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error; // The same search was switched on a moment ago.
  }
  // Two switches pressed at the same moment can both pass the count above, so it is checked again after the write.
  if ((await SearchCampaignModel.countDocuments(others)) < MAX_ALERTS) return "ok";
  await SearchCampaignModel.updateMany({ userId, "alert.key": key }, { $unset: { alert: 1 } });
  return "full";
}

/** Called when the app is opened: notes that the person is here, which keeps their alerts running, and counts what is waiting. */
export async function openedApp(userId: string): Promise<number> {
  await connectToDatabase();
  const now = Date.now();
  await SearchCampaignModel.updateMany({ userId, "alert.on": true, "alert.openedAt": { $lt: new Date(now - DAY_MS / 2) } }, { $set: { "alert.openedAt": new Date(now) } });
  const rows = await SearchCampaignModel.find({ userId, "alert.on": true }).select("alert.newIds").lean();
  return rows.reduce((sum, row) => sum + row.alert!.newIds.length, 0);
}

export type NewJobs = { id: string; title: string; fresh: boolean; checkedAt: Date; quiet: string[]; /** The whole batch, so a job that has since been deleted cannot keep the count up. */ jobIds: string[]; jobs: JobSearchResult[] };
function asResult(lead: JobLead & { _id: unknown }, fresh: boolean): JobSearchResult {
  return {
    id: String(lead._id), leadId: String(lead._id), source: (SEARCH_SOURCES as readonly string[]).includes(lead.source) ? (lead.source as SearchSource) : SEARCH_SOURCES[0],
    title: lead.title, company: lead.company, location: lead.location, postedText: lead.postedText, snippet: lead.snippet, listingUrl: lead.listingUrl, applicationUrl: lead.applicationUrl,
    applicationUrlType: lead.applicationUrlType as JobSearchResult["applicationUrlType"], searchQueryMatch: lead.searchQueryMatch as JobSearchResult["searchQueryMatch"], dedupeKey: lead.dedupeKey, duplicateGroupKey: lead.dedupeKey,
    seenBefore: !fresh, tracked: Boolean(lead.track?.stage),
  };
}

/** What each alert has found since the person last looked, or the last batch when there is nothing newer. */
export async function listNew(userId: string): Promise<NewJobs[]> {
  await connectToDatabase();
  const rows = await SearchCampaignModel.find({ userId, "alert.on": true }).select("query alert").sort({ startedAt: -1 }).lean();
  const wanted = rows.map((row) => (row.alert!.newIds.length ? row.alert!.newIds : row.alert!.shownIds));
  const leads = await JobLeadModel.find({ userId, _id: { $in: wanted.flat() } }).select("title company location postedText snippet listingUrl applicationUrl applicationUrlType searchQueryMatch source dedupeKey track.stage").lean();
  const byId = new Map(leads.map((lead) => [String(lead._id), lead as unknown as JobLead & { _id: unknown }]));
  return rows.map((row, index) => {
    const fresh = row.alert!.newIds.length > 0;
    const { jobTitle, location } = row.query as { jobTitle: string; location: string };
    return { id: String(row._id), title: `${jobTitle}, ${location}`, fresh, checkedAt: row.alert!.checkedAt, quiet: row.alert!.quiet, jobIds: wanted[index].map(String), jobs: [...wanted[index]].reverse().flatMap((id) => { const lead = byId.get(String(id)); return lead ? [asResult(lead, fresh)] : []; }) };
  });
}

/** Clears exactly the jobs that were on screen, so one that arrived in the meantime still counts as new. */
export async function markSeen(userId: string, batches: Array<{ id: string; jobIds: string[] }>): Promise<void> {
  await connectToDatabase();
  for (const { id, jobIds } of batches) {
    const ids = jobIds.map((jobId) => new Types.ObjectId(jobId));
    await SearchCampaignModel.updateOne({ _id: id, userId, "alert.newIds": { $in: ids } }, { $pull: { "alert.newIds": { $in: ids } }, $set: { "alert.shownIds": ids } });
  }
}

/** Runs searches whose day has come, or that were cut off last time, one after another. The boards are read with the same limits as a search a person starts. */
export async function runDueAlerts({ limit, until, stream = streamSearchJobs, searchMs = ONE_SEARCH_MS }: { limit: number; until: number; stream?: typeof streamSearchJobs; searchMs?: number }): Promise<{ checked: number; found: number }> {
  await connectToDatabase();
  let [checked, found] = [0, 0];
  const handled: Types.ObjectId[] = [];
  while (checked < limit && until - Date.now() > 20_000) {
    const now = Date.now();
    const campaign = await SearchCampaignModel.findOneAndUpdate(
      {
        "alert.on": true,
        _id: { $nin: handled },
        $or: [{ "alert.pending.0": { $exists: true } }, { "alert.checkedAt": { $lte: new Date(now - DAY_MS) } }],
        "alert.openedAt": { $gte: new Date(now - PAUSE_AFTER_DAYS * DAY_MS) },
      },
      { $set: { "alert.checkedAt": new Date(now) } },
      { sort: { "alert.checkedAt": 1 }, returnDocument: "after" },
    ).lean();
    if (!campaign) break;
    handled.push(campaign._id);
    checked += 1;
    const request = readRequest(campaign);
    const mine = { _id: campaign._id, "alert.on": true };
    if (!request) {
      await SearchCampaignModel.updateOne(mine, { $unset: { "alert.pending": 1 }, $set: { "alert.resumes": 0 } });
      continue;
    }
    const userId = String(campaign.userId);
    const alert = campaign.alert as { pending?: string[]; quiet?: string[]; resumes?: number } | undefined;
    const resuming = alert?.pending?.length ? alert.pending : null;
    const sources = (resuming ?? request.selectedSources) as SearchRequest["selectedSources"];
    // Boards that did not answer, as shown to the person. A pass that resumes keeps the earlier list until a board answers.
    const quiet = new Set<string>(resuming ? alert?.quiet ?? [] : request.selectedSources);
    // Boards with no outcome yet. A board that reported an error or a block has answered, even though it failed.
    const unfinished = new Set<string>(sources);
    const signal = AbortSignal.timeout(Math.min(searchMs, until - now));
    try {
      for await (const event of stream({ ...request, selectedSources: sources, maxResultsPerSource: 25 }, { signal })) {
        if (event.type === "source-progress" && (event.status === "complete" || event.status === "blocked" || event.status === "error")) unfinished.delete(event.source);
        if (event.type === "source-progress" && event.status === "complete") quiet.delete(event.source);
        if (event.type !== "result") continue;
        const { isNew, lead } = await recordSearchLead(userId, String(campaign._id), event.result);
        if (!isNew) continue;
        // Saved one by one: a function that is cut off must not leave a job marked as found that nobody was told about.
        const kept = await SearchCampaignModel.updateOne(mine, { $push: { "alert.newIds": { $each: [lead._id], $slice: -KEEP_NEW } } });
        if (!kept.matchedCount) break; // Switched off while it ran.
        found += 1;
      }
    } catch (error) {
      if (!signal.aborted) reportFailure("search-alert", error);
    }
    // Cut off by the time limit: the boards still without an answer are due on the next pass. Their search is not lost,
    // and a run that keeps being cut off gives them up after MAX_RESUMES passes, until their day comes round again.
    const cut = signal.aborted;
    const resumes = cut && unfinished.size > 0 ? (alert?.resumes ?? 0) + 1 : 0;
    if (resumes > 0 && resumes <= MAX_RESUMES) {
      await SearchCampaignModel.updateOne(mine, { $set: { "alert.quiet": [...quiet], "alert.pending": [...unfinished], "alert.resumes": resumes } });
    } else {
      await SearchCampaignModel.updateOne(mine, { $set: { "alert.quiet": [...quiet], "alert.resumes": 0 }, $unset: { "alert.pending": 1 } });
    }
  }
  return { checked, found };
}
