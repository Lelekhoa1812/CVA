import { boundedJson } from "@/lib/http/json";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mergePreferences } from "@/lib/auto-apply/candidate";
import { AGENT_DAILY_CAP } from "@/lib/auto-apply/agent-run";
import { agentAvailable } from "@/lib/auto-apply/worker";
import { loadUserContext } from "@/lib/auto-apply/engine";
import { isAuthPayload, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { connectToDatabase } from "@/lib/db";
import { UserModel } from "@/lib/models/User";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const short = z.string().trim().max(200).default("");
const preferencesSchema = z.object({
  workRights: short,
  requiresSponsorship: z.enum(["", "yes", "no"]).default(""),
  salaryExpectation: short,
  noticePeriod: short,
  currentLocation: short,
  willingToRelocate: z.enum(["", "yes", "no"]).default(""),
  hybridOk: z.enum(["", "yes", "no"]).default(""),
  howHeard: short,
  github: short,
  currentCompany: short,
  standingConsent: z.enum(["", "yes"]).default(""),
});

export async function GET(req: NextRequest) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { storedPreferences, profile } = await loadUserContext(auth.userId);
  return NextResponse.json({
    preferences: mergePreferences(storedPreferences),
    hasProfile: Boolean(profile && (profile.name || (profile.experiences || []).length)),
    profileName: profile?.name || "",
    agent: { ...(await agentAvailable(auth.userId)), dailyCap: AGENT_DAILY_CAP },
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const body = (await boundedJson(req)) as Record<string, unknown> | null;
  const parsed = preferencesSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid preferences.", code: errorCodeFor(400) }, { status: 400 });
  await connectToDatabase();
  // Only what was sent is changed, so a page that knows fewer settings never clears the others.
  const sent = Object.entries(parsed.data).filter(([key]) => key in (body || {}));
  if (!sent.length) return NextResponse.json({ error: "Nothing to save.", code: errorCodeFor(400) }, { status: 400 });
  const user = await UserModel.findOneAndUpdate({ _id: auth.userId }, { $set: Object.fromEntries(sent.map(([key, value]) => [`autoApplyPreferences.${key}`, value])) }, { returnDocument: "after" }).lean();
  return NextResponse.json({ preferences: mergePreferences(user?.autoApplyPreferences) });
}

export const POST = notAllowed("GET, PUT");
export const PATCH = notAllowed("GET, PUT");
export const DELETE = notAllowed("GET, PUT");
