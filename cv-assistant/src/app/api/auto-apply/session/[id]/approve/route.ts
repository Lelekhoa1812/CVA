import { boundedJson } from "@/lib/http/json";
import { isValidObjectId } from "mongoose";
import { after, NextRequest, NextResponse } from "next/server";
import { reportFailure } from "@/lib/report";
import { kickAgent } from "@/lib/auto-apply/agent-run";
import { approvePreparedJob } from "@/lib/auto-apply/approval";
import { logAutoApplyEvent } from "@/lib/auto-apply/persistence";
import { isAuthPayload, loadOwnedSession, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Batch approval: approves every prepared application (or the listed ones) whose answers are complete.
// The approved payload is hashed so what the user approved is exactly what the autofill pack contains.
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { id } = await context.params;
  const session = await loadOwnedSession(auth.userId, id);
  if (!session) return NextResponse.json({ error: "Session not found.", code: errorCodeFor(404) }, { status: 404 });

  // A malformed or ambiguous body must never widen the approval to the whole session: it names the jobs or says `all`.
  const body: { jobIds?: unknown; undo?: boolean; all?: boolean; reviewedHashes?: Record<string, string> } | null = await boundedJson(req);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send a JSON body.", code: errorCodeFor(400) }, { status: 400 });
  const jobIds = Array.isArray(body.jobIds) ? body.jobIds.filter((value): value is string => typeof value === "string" && isValidObjectId(value)) : null;
  if (body.jobIds !== undefined && (!Array.isArray(body.jobIds) || jobIds?.length !== body.jobIds.length)) return NextResponse.json({ error: "jobIds must be an array of job ids.", code: errorCodeFor(400) }, { status: 400 });
  if (!jobIds && body.all !== true) return NextResponse.json({ error: "List jobIds or pass all: true.", code: errorCodeFor(400) }, { status: 400 });
  const filter: Record<string, unknown> = { sessionId: id, userId: auth.userId, status: body.undo ? "approved" : "prepared" };
  if (jobIds) filter._id = { $in: jobIds };
  const jobs = await AutoApplyJobCandidateModel.find(filter).select("_id title company").lean();

  const approved: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  // One application that cannot be saved must not hide what happened to the others.
  const act = async (job: (typeof jobs)[number]) => {
    const draft = await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: job._id, userId: auth.userId });
    if (!draft) {
      skipped.push({ id: job._id.toString(), reason: "No prepared application" });
      return;
    }
    if (body.undo) {
      await draft.updateOne({ $set: { finalReviewStatus: "ready", approvedAt: null } });
      await AutoApplyJobCandidateModel.updateOne({ _id: job._id }, { $set: { status: "prepared", approvedAt: null }, $push: { stageHistory: { stage: "prepared", at: new Date(), note: "Approval withdrawn" } } });
      approved.push(job._id.toString());
      return;
    }
    const result = await approvePreparedJob({ jobId: job._id.toString(), userId: auth.userId, reviewedHash: body.reviewedHashes?.[job._id.toString()] });
    if (result.ok) approved.push(job._id.toString());
    else if (result.reason) skipped.push({ id: job._id.toString(), reason: result.reason });
  };
  // An id that is not waiting for approval is named, so a stale page cannot look as if it had worked.
  for (const missing of jobIds?.filter((wanted) => !jobs.some((job) => job._id.toString() === wanted)) ?? []) skipped.push({ id: missing, reason: body.undo ? "Not approved" : "Not waiting for approval" });
  for (const job of jobs) {
    await act(job).catch((error) => {
      reportFailure("approve", error);
      skipped.push({ id: job._id.toString(), reason: "Could not be saved. Please try again" });
    });
  }
  if (approved.length) {
    await logAutoApplyEvent({ userId: auth.userId, sessionId: id, type: body.undo ? "approval_withdrawn" : "approved", message: `${body.undo ? "Withdrew approval for" : "Approved"} ${approved.length} application${approved.length === 1 ? "" : "s"}.` });
    await session.updateOne({ $set: { status: "review" } });
    if (!body.undo) after(() => kickAgent({ sessionId: id, userId: auth.userId }));
  }
  return NextResponse.json({ approved, skipped });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
