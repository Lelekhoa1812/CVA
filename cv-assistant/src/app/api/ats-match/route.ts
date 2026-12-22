import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, withSession } from "@/lib/http/route";
import { buildAtsReport, jobKeywords, profileText } from "@/lib/jobs/ats-report";
import { UserModel } from "@/lib/models/User";
import { modelRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const schema = z.object({ jobText: z.string().trim().min(80).max(40_000), resumeText: z.string().max(80_000).optional() });

/** Compares one resume (or, without one, the whole profile) with a job advert. */
export const POST = (req: NextRequest) => withSession(req, async (auth) => {
  const limited = modelRateLimit(auth.userId, "ats", 20);
  if (limited) return limited;
  const body = await readJsonBody(req, { maxBytes: 400_000 });
  if (!body.ok) return body.response;
  const parsed = schema.safeParse(body.data);
  if (!parsed.success) return badRequest("Paste the full job description first.");
  const user = await UserModel.findById(auth.userId).select("profile").lean();
  const profile = profileText(user?.profile);
  return NextResponse.json({ report: buildAtsReport({ ...(await jobKeywords(parsed.data.jobText, req.signal)), resumeText: parsed.data.resumeText ?? profile, profileText: profile }) });
});
