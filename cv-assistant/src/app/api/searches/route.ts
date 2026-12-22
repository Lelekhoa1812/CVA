import { NextResponse, type NextRequest } from "next/server";
import { withSession } from "@/lib/http/route";
import { SearchCampaignModel } from "@/lib/models/SearchCampaign";
import { searchRequestSchema } from "@/lib/search/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Earlier searches, newest first, one per distinct set of terms. */
export const GET = (req: NextRequest) => withSession(req, async (auth) => {
  const campaigns = await SearchCampaignModel.find({ userId: auth.userId }).select("query totalResults startedAt status").sort({ startedAt: -1 }).limit(60).lean();
  const seen = new Set<string>();
  const searches = campaigns.flatMap((campaign) => {
    const { instructionExpansion: _expansion, ...query } = campaign.query as Record<string, unknown>;
    const request = searchRequestSchema.safeParse(query);
    if (!request.success) return [];
    const { jobTitle, location, filters, searchInstruction } = request.data;
    const key = JSON.stringify([jobTitle.toLowerCase(), location.toLowerCase(), filters, searchInstruction || ""]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ id: String(campaign._id), request: request.data, totalResults: campaign.totalResults, ranAt: campaign.startedAt }];
  });
  return NextResponse.json({ searches: searches.slice(0, 8) });
});
