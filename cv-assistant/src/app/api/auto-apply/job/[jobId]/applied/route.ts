import { readObjectBody } from "@/lib/http/json";
import { NextRequest, NextResponse } from "next/server";
import { logAutoApplyEvent } from "@/lib/auto-apply/persistence";
import { isAuthPayload, loadOwnedJob, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { recordAppliedByUser } from "@/lib/auto-apply/applied";
import { releaseSubmission } from "@/lib/auto-apply/submission-ledger";
import { untrackApplied } from "@/lib/jobs/tracker";
import { normalizeStage } from "@/lib/auto-apply/state";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Records that the candidate submitted the application on the employer's site. The engine cannot see the
// employer's confirmation page, so this is the candidate's own attestation and is labelled that way everywhere.
export async function POST(req: NextRequest, context: { params: Promise<{ jobId: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { jobId } = await context.params;
  const job = await loadOwnedJob(auth.userId, jobId);
  if (!job) return NextResponse.json({ error: "Application not found.", code: errorCodeFor(404) }, { status: 404 });
  const body = (await readObjectBody(req)) as { confirm?: boolean; undo?: boolean; notSent?: boolean };

  const stage = normalizeStage(job.status);
  // After an uncertain attempt, only the applicant's own check can free the posting for another try.
  if (body.notSent) {
    if (!(await releaseSubmission(auth.userId, job)) && job.agent?.status !== "uncertain") return NextResponse.json({ error: "There is no unconfirmed attempt to clear.", code: errorCodeFor(409) }, { status: 409 });
    await AutoApplyJobCandidateModel.updateOne({ _id: job._id, "agent.status": "uncertain" }, { $set: { agent: null, lastError: "" } });
    await logAutoApplyEvent({ userId: auth.userId, sessionId: job.sessionId.toString(), jobCandidateId: job._id.toString(), type: "attempt_cleared", message: `You checked: ${job.title} at ${job.company} was not sent. It can be tried again.` });
    return NextResponse.json({ stage });
  }
  if (body.undo) {
    if (stage !== "applied") return NextResponse.json({ error: "This application is not marked as applied.", code: errorCodeFor(409) }, { status: 409 });
    await AutoApplyJobCandidateModel.updateOne({ _id: job._id }, { $set: { status: "approved", appliedAt: null }, $push: { stageHistory: { stage: "approved", at: new Date(), note: "Applied status undone" } } });
    await releaseSubmission(auth.userId, job);
    const untrack = () => untrackApplied(auth.userId, job).then(() => true, () => false);
    if (!(await untrack()) && !(await untrack())) return NextResponse.json({ error: "This is no longer marked as applied here, but My jobs could not be updated. Change it there too.", code: errorCodeFor(503) }, { status: 503 });
    return NextResponse.json({ stage: "approved" });
  }
  if (!body.confirm) return NextResponse.json({ error: "Confirm that you submitted this application.", code: errorCodeFor(400) }, { status: 400 });
  if (stage === "applied") return NextResponse.json({ stage: "applied", already: true });
  if (stage !== "approved") return NextResponse.json({ error: "Approve this application before marking it applied.", code: errorCodeFor(409) }, { status: 409 });

  await recordAppliedByUser(auth.userId, job);
  return NextResponse.json({ stage: "applied" });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
