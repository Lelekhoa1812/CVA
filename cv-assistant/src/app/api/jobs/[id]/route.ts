import { NextResponse, type NextRequest } from "next/server";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, notFound, withSession } from "@/lib/http/route";
import { latestFit } from "@/lib/jobs/fit";
import { sentRecord } from "@/lib/jobs/sent";
import { applicationsFor, findJob, jobPatchSchema, stageChange, withFullDescription } from "@/lib/jobs/tracker";
import { JobEvaluationModel } from "@/lib/models/JobEvaluation";
import { ApplicationEventModel } from "@/lib/models/ApplicationEvent";
import { CareerDocumentModel } from "@/lib/models/CareerDocument";
import { InterviewPrepModel } from "@/lib/models/InterviewPrep";
import { notAllowed } from "@/lib/http/method";
import { errorCodeFor } from "@/lib/http/error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** A stage change that loses the race is worked out again on fresh data; a few tries cover two or three moves at once. */
const MAX_PATCH_ATTEMPTS = 3;
type Context = { params: Promise<{ id: string }> };

export const GET = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  if (req.nextUrl.searchParams.get("full") === "1") await withFullDescription(job, req.signal);
  const [prep, fit, applications] = await Promise.all([InterviewPrepModel.findOne({ userId: auth.userId, leadId: job._id }).lean(), latestFit(auth.userId, String(job._id)), applicationsFor(auth.userId, [job._id])]);
  return NextResponse.json({ job, prep, fit, application: applications.get(String(job._id)) || null });
});

export const PATCH = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 120_000 });
  if (!body.ok) return body.response;
  const parsed = jobPatchSchema.safeParse(body.data);
  if (!parsed.success) {
    const issue = parsed.error.issues.find((item) => ["interviewAt", "applicationUrl"].includes(String(item.path[0])));
    return badRequest(issue?.message || "Check the job details and try again.");
  }
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const { stage, notes, followUpOn, interviewAt, description, offer, sentResume, sentLetter, ...plain } = parsed.data;
  const sent: Record<string, unknown> = {};
  for (const [field, kind, choice] of [["resume", "resume", sentResume], ["letter", "letter", sentLetter]] as const) {
    if (choice === undefined) continue;
    const record = await sentRecord(auth.userId, kind, choice);
    if (record === undefined) return badRequest("Choose one of your own finished documents.");
    sent[`track.${field}`] = record;
  }
  if (offer !== undefined) sent["track.offer"] = offer;
  const model = job.model("JobLead");
  const where = { _id: job._id, userId: auth.userId };
  // The change is worked out from the track it is written over. If another request moves the stage first, the write is refused and the
  // change is worked out again from the fresh track, so the stage history gets this move too and nothing is written twice.
  const build = (track: typeof job.track) => {
    const fields = { ...sent };
    // Nothing to clear on a job that is not tracked, and writing null would start a half-made record.
    if (!track?.stage) for (const [key, value] of Object.entries(fields)) if (value === null) delete fields[key];
    // Correcting a search result does not track it, but a note or a reminder only makes sense on a tracked job.
    const tracked = Boolean(track?.stage);
    // An interview date says where the job is up to, so nobody has to move the stage as well.
    const booked = Boolean(interviewAt) && [undefined, "saved", "applied"].includes(track?.stage ?? undefined);
    const next = stage || (booked ? "interview" : !tracked && (notes !== undefined || followUpOn !== undefined || Object.keys(fields).length > 0) ? "saved" : undefined);
    const change = next ? stageChange(next, track) : { $set: (tracked ? { "track.updatedAt": new Date() } : {}) as Record<string, unknown> };
    // A date that is moved or cleared keeps its old value, so a cancellation file can name it. A date that is only set keeps nothing new.
    const earlier: Record<string, unknown> = {};
    if (track?.interviewAt && interviewAt !== undefined && (!interviewAt || new Date(interviewAt).getTime() !== new Date(track.interviewAt).getTime())) earlier["track.calendarBefore.interviewAt"] = track.interviewAt;
    if (track?.followUpOn && followUpOn !== undefined && followUpOn !== track.followUpOn) earlier["track.calendarBefore.followUpOn"] = track.followUpOn;
    Object.assign(change.$set, plain, fields, earlier, notes === undefined ? {} : { "track.notes": notes }, followUpOn === undefined ? {} : { "track.followUpOn": followUpOn }, interviewAt === undefined || (!tracked && !interviewAt) ? {} : { "track.interviewAt": interviewAt && new Date(interviewAt) }, description === undefined ? {} : { canonicalJobDescription: description });
    return change;
  };
  for (let attempt = 1; attempt <= MAX_PATCH_ATTEMPTS; attempt++) {
    const current: typeof job | null = attempt === 1 ? job : await model.findOne(where);
    if (!current) return notFound("Job");
    const change = build(current.track);
    const saved = await model.findOneAndUpdate({ ...where, "track.stage": current.track?.stage ?? { $exists: false } }, change, { returnDocument: "after" });
    if (saved) return NextResponse.json({ job: saved });
  }
  return NextResponse.json({ error: "Another change to this job was saved at the same time. Try again.", code: errorCodeFor(409) }, { status: 409 });
});

/** Stops tracking. The search result itself stays, so tracking it again brings it back. */
export const DELETE = (req: NextRequest, context: Context) => withSession(req, async (auth) => {
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  if (["manual", "auto_apply"].includes(job.source) && !job.campaignIds.length) {
    await Promise.all([InterviewPrepModel.deleteOne({ userId: auth.userId, leadId: job._id }), JobEvaluationModel.deleteMany({ userId: auth.userId, leadId: job._id }),
      // A document made for the job is the person's own work, so it stays and only loses the link.
      ApplicationEventModel.deleteMany({ userId: auth.userId, leadId: job._id }), CareerDocumentModel.updateMany({ userId: auth.userId, leadId: job._id }, { $set: { leadId: null } })]);
    await job.deleteOne();
  } else {
    await job.updateOne({ $unset: { track: "" } });
  }
  return NextResponse.json({ ok: true });
});

export const POST = notAllowed("GET, PATCH, DELETE");
export const PUT = notAllowed("GET, PATCH, DELETE");
