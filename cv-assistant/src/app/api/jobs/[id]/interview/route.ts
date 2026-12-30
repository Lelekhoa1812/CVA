import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, notFound, withSession } from "@/lib/http/route";
import { buildInterviewPrep } from "@/lib/jobs/interview-prep";
import { findJob, withFullDescription } from "@/lib/jobs/tracker";
import { InterviewPrepModel } from "@/lib/models/InterviewPrep";
import { UserModel, type Profile } from "@/lib/models/User";
import { modelRateLimit } from "@/lib/rate-limit";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
type Context = { params: Promise<{ id: string }> };

export const POST = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const limited = await modelRateLimit(auth.userId, "interview", 6);
  if (limited) return limited;
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const description = (await withFullDescription(job, req.signal)) || job.snippet || "";
  if (description.length < 80) return badRequest("Add the job description to this job first.");
  const user = await UserModel.findById(auth.userId).select("profile").lean();
  if (!user?.profile?.experiences?.length && !user?.profile?.projects?.length) return badRequest("Add your experience to your profile first, so the answers can use it.");
  try {
    const prep = await buildInterviewPrep({ title: job.title, company: job.company, description }, user.profile as Partial<Profile>, req.signal);
    return NextResponse.json({ prep: await InterviewPrepModel.findOneAndUpdate({ userId: auth.userId, leadId: job._id }, { $set: prep }, { upsert: true, returnDocument: "after" }).lean() });
  } catch {
    return NextResponse.json({ error: "The questions could not be written just now. Please try again.", code: errorCodeFor(502) }, { status: 502 });
  }
});

const notesSchema = z.object({ questionId: z.string().max(60), notes: z.string().max(4_000) });
export const PATCH = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 20_000, schema: notesSchema });
  if (!body.ok) return body.response;
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const saved = await InterviewPrepModel.updateOne({ userId: auth.userId, leadId: job._id, "questions.id": body.data.questionId }, { $set: { "questions.$.notes": body.data.notes } });
  return saved.matchedCount ? NextResponse.json({ ok: true }) : notFound("Question");
});

export const GET = notAllowed("POST, PATCH");
export const PUT = notAllowed("POST, PATCH");
export const DELETE = notAllowed("POST, PATCH");
