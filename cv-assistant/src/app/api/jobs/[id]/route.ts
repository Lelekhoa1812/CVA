import { NextResponse, type NextRequest } from "next/server";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, notFound, withSession } from "@/lib/http/route";
import { findJob, jobPatchSchema, stageChange } from "@/lib/jobs/tracker";
import { InterviewPrepModel } from "@/lib/models/InterviewPrep";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export const GET = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const prep = await InterviewPrepModel.findOne({ userId: auth.userId, leadId: job._id }).lean();
  return NextResponse.json({ job, prep });
});

export const PATCH = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 120_000 });
  if (!body.ok) return body.response;
  const parsed = jobPatchSchema.safeParse(body.data);
  if (!parsed.success) return badRequest("Check the job details and try again.");
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const { stage, notes, followUpOn, description, ...plain } = parsed.data;
  const change = stage ? stageChange(stage, job.track) : { $set: { "track.updatedAt": new Date() } as Record<string, unknown> };
  Object.assign(change.$set, plain, notes === undefined ? {} : { "track.notes": notes }, followUpOn === undefined ? {} : { "track.followUpOn": followUpOn }, description === undefined ? {} : { canonicalJobDescription: description });
  const saved = await job.model("JobLead").findOneAndUpdate({ _id: job._id, userId: auth.userId }, change, { returnDocument: "after" });
  return NextResponse.json({ job: saved });
});

/** Stops tracking. The search result itself stays, so tracking it again brings it back. */
export const DELETE = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  if (["manual", "auto_apply"].includes(job.source) && !job.campaignIds.length) {
    await InterviewPrepModel.deleteOne({ userId: auth.userId, leadId: job._id });
    await job.deleteOne();
  } else {
    await job.updateOne({ $unset: { track: "" } });
  }
  return NextResponse.json({ ok: true });
});
