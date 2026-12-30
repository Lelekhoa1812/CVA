import { ApplicationEventModel } from "@/lib/models/ApplicationEvent";
import { JobLeadModel } from "@/lib/models/JobLead";
import { SearchCampaignModel } from "@/lib/models/SearchCampaign";
import type { PersistedSearchCampaignInput } from "@/lib/career/types";
import type { JobSearchResult } from "@/lib/search/types";
import { canonicalizeListingUrl } from "@/lib/search/server/utils";

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The canonical listing without a trailing slash, so a stored "/listing/9/?utm=x#top" still starts with it. */
function listingPrefix(canonical: string) {
  return canonical.replace(/\/+$/, "");
}

export async function createPersistedSearchCampaign(userId: string, request: PersistedSearchCampaignInput) {
  return SearchCampaignModel.create({
    userId,
    query: request,
    status: "active",
    startedAt: new Date(),
  });
}

export async function recordSearchLead(
  userId: string,
  campaignId: string,
  result: JobSearchResult,
) {
  // A job is the same job when its listing is the same. Leads stored before the key changed used the apply link, so the
  // listing URL is matched too. Stored listing URLs keep their tracking parameters, slash and fragment, so candidates are
  // found by their prefix and then compared in canonical form. A listing that only shares an apply link stays a separate lead.
  const listing = canonicalizeListingUrl(result.listingUrl);
  const candidates = listing
    ? await JobLeadModel.find({ userId, listingUrl: { $regex: `^${escapeRegExp(listingPrefix(listing))}` } }).select("dedupeKey listingUrl").lean()
    : [];
  const sameListing = candidates.find((row) => canonicalizeListingUrl(row.listingUrl) === listing);
  const earlier = (await JobLeadModel.findOne({ userId, dedupeKey: result.dedupeKey }).select("dedupeKey").lean()) ?? sameListing;
  const key = { userId, dedupeKey: earlier?.dedupeKey ?? result.dedupeKey };
  const change = {
    $addToSet: { campaignIds: campaignId },
    $set: {
      title: result.title,
      company: result.company,
      location: result.location,
      postedText: result.postedText,
      snippet: result.snippet,
      listingUrl: result.listingUrl,
      applicationUrl: result.applicationUrl,
      applicationUrlType: result.applicationUrlType,
      searchQueryMatch: result.searchQueryMatch,
      source: result.source,
      lastSeenAt: new Date(),
    },
    $setOnInsert: { lifecycleState: "lead_found" as const },
  };
  // One atomic write, because two searches can find the same job at the same moment. The loser of that race retries once as an update.
  const save = () => JobLeadModel.findOneAndUpdate(key, change, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true, includeResultMetadata: true });
  const saved = await save().catch((error: { code?: number }) => {
    if (error?.code !== 11000) throw error;
    return save();
  });
  const lead = saved.value!;
  if (saved.lastErrorObject?.updatedExisting) return { lead, isNew: false };

  await ApplicationEventModel.create({
    userId,
    leadId: lead._id,
    type: "lead_found",
    payload: {
      source: result.source,
      queryMatch: result.searchQueryMatch,
      campaignId,
    },
  });

  return { lead, isNew: true };
}

export async function completePersistedSearchCampaign(
  campaignId: string,
  data: { totalResults: number; blockedSources: string[]; errorMessage?: string; status?: "completed" | "failed" | "canceled" },
) {
  await SearchCampaignModel.findByIdAndUpdate(campaignId, {
    $set: {
      totalResults: data.totalResults,
      blockedSources: data.blockedSources,
      errorMessage: data.errorMessage || "",
      status: data.status || "completed",
      completedAt: new Date(),
    },
  });
}
