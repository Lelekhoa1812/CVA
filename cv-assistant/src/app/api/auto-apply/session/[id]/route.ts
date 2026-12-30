import { boundedJson } from "@/lib/http/json";
import { Types } from "mongoose";
import { after, NextRequest, NextResponse } from "next/server";
import { buildGroundTruthSnapshot, suggestGroundTruthSelection } from "@/lib/auto-apply/ground-truth";
import { ownedResumeId } from "@/lib/auto-apply/resume-choice";
import { isAuthPayload, loadOwnedSession, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { countStages, deriveSessionPhase, isRunStalled, normalizeStage, stalledRunMessage, withJobDefaults } from "@/lib/auto-apply/state";
import { claimOwnedStalledRun, continueStalledRun, SILENT_MS } from "@/lib/auto-apply/sweep";
import { mergeFilterChanges, updateAutoApplySessionSchema } from "@/lib/auto-apply/types";
import { recoverAbandoned } from "@/lib/auto-apply/worker";
import { reportFailure } from "@/lib/report";
import { deleteAutoApplySession } from "@/lib/auto-apply/delete-session";
import { logAutoApplyEvent } from "@/lib/auto-apply/persistence";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyEventModel } from "@/lib/models/AutoApplyEvent";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { UserModel, type Profile } from "@/lib/models/User";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";
import { isUnchanged, sessionEtag, SESSION_JOB_LIST_SELECT, slimSessionForPoll } from "@/lib/auto-apply/session-poll";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { id } = await context.params;
  let session = await loadOwnedSession(auth.userId, id);
  if (!session) return NextResponse.json({ error: "Session not found.", code: errorCodeFor(404) }, { status: 404 });

  // A stop nobody confirmed must not say Stopping for good. A silent search or preparation is left for the same rescue the sweep uses.
  if (session.run?.phase === "cancelled" && isRunStalled(session.run)) {
    await AutoApplySessionModel.updateOne(
      { _id: id, userId: auth.userId, "run.updatedAt": session.run?.updatedAt ?? null },
      { $set: { "run.phase": "idle", "run.message": stalledRunMessage("cancelled"), "run.updatedAt": new Date(), status: "stopped" } },
    );
    await AutoApplyJobCandidateModel.updateMany({ userId: auth.userId, sessionId: id, status: "preparing" }, { $set: { status: "selected", preparingStartedAt: null } });
    session = (await loadOwnedSession(auth.userId, id)) || session;
  } else if (session.run?.phase && ["searching", "scoring", "preparing"].includes(session.run.phase) && (!session.run.updatedAt || Date.now() - new Date(session.run.updatedAt).getTime() > SILENT_MS)) {
    const rescue = await claimOwnedStalledRun(id, auth.userId);
    if (rescue) after(() => continueStalledRun(rescue).catch((error: unknown) => reportFailure("auto-apply-rescue", error)));
    session = (await loadOwnedSession(auth.userId, id)) || session;
  }

  // The same for the agent: a killed run must not show "In progress" for good.
  if (await recoverAbandoned(auth.userId, { sessionId: id })) session = (await loadOwnedSession(auth.userId, id)) || session;

  const [jobs, drafts, events] = await Promise.all([
    AutoApplyJobCandidateModel.find({ userId: auth.userId, sessionId: id })
      .select(SESSION_JOB_LIST_SELECT)
      .sort({ fitScore: -1, _id: 1 })
      .lean(),
    // The page asks for this every few seconds during a run, so the database counts the missing answers and the letters stay there.
    AutoApplyApplicationDraftModel.aggregate<{ jobCandidateId: Types.ObjectId; missing: number }>([
      { $match: { userId: new Types.ObjectId(auth.userId), sessionId: session._id } },
      { $project: {
        jobCandidateId: 1,
        missing: { $size: { $filter: { input: { $ifNull: ["$answers", []] }, cond: { $eq: ["$$this.needsInput", true] } } } },
      } },
    ]),
    AutoApplyEventModel.find({ userId: auth.userId, sessionId: id }).select("type message createdAt").sort({ createdAt: -1 }).limit(40).lean(),
  ]);
  const draftByJob = new Map(drafts.map((draft) => [draft.jobCandidateId.toString(), draft]));
  const slim = jobs.map((job) => {
    const draft = draftByJob.get(job._id.toString());
    return {
      ...withJobDefaults(job as unknown as Record<string, unknown>),
      status: normalizeStage(job.status),
      missingAnswers: draft?.missing || 0,
    };
  });
  const counts = countStages(slim.map((job) => job.status));
  const phase = deriveSessionPhase(session.run?.phase, counts);
  // Polls ask with the ETag of the last answer. When nothing has changed, a 304 with no body is enough.
  const body = JSON.stringify({
    session: slimSessionForPoll(session.toObject()),
    jobs: slim,
    counts,
    phase,
    events: events.reverse(),
  });
  const etag = sessionEtag(body);
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (isUnchanged(req.headers.get("if-none-match"), etag)) return new NextResponse(null, { status: 304, headers });
  return new NextResponse(body, { status: 200, headers: { ...headers, "Content-Type": "application/json" } });
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { id } = await context.params;
  const session = await loadOwnedSession(auth.userId, id);
  if (!session) return NextResponse.json({ error: "Session not found.", code: errorCodeFor(404) }, { status: 404 });
  if (["searching", "scoring", "preparing"].includes(session.run?.phase || "")) {
    return NextResponse.json({ error: "Wait for the current run to finish before changing settings.", code: errorCodeFor(409) }, { status: 409 });
  }
  const rawBody = await boundedJson(req);
  const parsed = updateAutoApplySessionSchema.safeParse(rawBody);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid session update.", code: errorCodeFor(400) }, { status: 400 });

  // Status is system-owned: it is never accepted from the client. Filters are merged, not replaced.
  const update: Record<string, unknown> = {};
  if (parsed.data.mode) update.mode = parsed.data.mode;
  if (typeof parsed.data.prompt === "string" && parsed.data.prompt.trim()) update.prompt = parsed.data.prompt.trim();
  if (parsed.data.filters) {
    const filters = mergeFilterChanges(session.filters as object, parsed.data.filters, (rawBody as { filters?: unknown }).filters);
    update.filters = { ...filters, resumeDocumentId: await ownedResumeId(auth.userId, (filters as { resumeDocumentId?: string }).resumeDocumentId) };
  }
  if (parsed.data.selectedGroundTruthIds || typeof parsed.data.allowFullResumeContext === "boolean") {
    const user = await UserModel.findById(auth.userId).lean();
    const profile = user?.profile as Partial<Profile> | undefined;
    const allowFull = parsed.data.allowFullResumeContext ?? session.allowFullResumeContext;
    const selectedIds = parsed.data.selectedGroundTruthIds?.length
      ? parsed.data.selectedGroundTruthIds
      : suggestGroundTruthSelection(profile, parsed.data.prompt || session.prompt, 8);
    update.sessionGroundTruthSnapshot = buildGroundTruthSnapshot(profile, selectedIds, allowFull);
    update.selectedGroundTruthIds = selectedIds;
    update.allowFullResumeContext = allowFull;
  }
  await session.updateOne({ $set: update });
  await logAutoApplyEvent({ userId: auth.userId, sessionId: id, type: "session_updated", message: "Search settings updated." });
  const fresh = await loadOwnedSession(auth.userId, id);
  return NextResponse.json({ session: fresh });
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { id } = await context.params;
  const result = Types.ObjectId.isValid(id) ? await deleteAutoApplySession(auth.userId, id) : "missing";
  if (result === "missing") return NextResponse.json({ error: "Session not found.", code: errorCodeFor(404) }, { status: 404 });
  if (result === "busy") return NextResponse.json({ error: "This search is still working. Stop it, wait for it to finish, then delete it.", code: errorCodeFor(409) }, { status: 409 });
  return NextResponse.json({ ok: true });
}

export const POST = notAllowed("GET, PATCH, DELETE");
export const PUT = notAllowed("GET, PATCH, DELETE");
