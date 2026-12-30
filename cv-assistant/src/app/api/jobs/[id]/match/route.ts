import { NextResponse, type NextRequest } from "next/server";
import { badRequest, notFound, withSession } from "@/lib/http/route";
import { buildAtsReport, jobKeywords, profileText } from "@/lib/jobs/ats-report";
import { findJob, withFullDescription } from "@/lib/jobs/tracker";
import { UserModel } from "@/lib/models/User";
import { modelRateLimit } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Compares the whole profile with a tracked job. A search result holds only a snippet, so the full advert is read first and kept. */
export const POST = (req: NextRequest, context: { params: Promise<{ id: string }> }) => withSession(req, async (auth) => {
  const limited = await modelRateLimit(auth.userId, "ats", 20);
  if (limited) return limited;
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const text = await withFullDescription(job, req.signal);
  if (text.length < 80) return badRequest("We could not read the full advert. Paste the job description into this job first.");
  const user = await UserModel.findById(auth.userId).select("profile").lean();
  const profile = profileText(user?.profile);
  return NextResponse.json({ report: buildAtsReport({ ...(await jobKeywords(text, req.signal)), resumeText: profile, profileText: profile }), description: text });
});

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
