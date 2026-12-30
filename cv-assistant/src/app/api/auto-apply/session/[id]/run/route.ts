import { readObjectBody } from "@/lib/http/json";
import { modelRateLimit } from "@/lib/rate-limit";
import { after, NextRequest, NextResponse } from "next/server";
import { claimRun, preparePending, startHeartbeat, runPipeline } from "@/lib/auto-apply/engine";
import { isAuthPayload, loadOwnedSession, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Starts the pipeline and returns immediately; the work continues after the response and the UI polls progress.
// mode "prepare" skips discovery and only prepares jobs already selected.
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const limited = await modelRateLimit(auth.userId, 'run', 6);
  if (limited) return limited;
  const { id } = await context.params;
  const session = await loadOwnedSession(auth.userId, id);
  if (!session) return NextResponse.json({ error: "Session not found.", code: errorCodeFor(404) }, { status: 404 });

  const body = (await readObjectBody(req)) as { mode?: string };
  // A session made for one job in My jobs never searches for others.
  const prepareOnly = body.mode === "prepare" || Boolean(session.leadId);

  const runId = await claimRun(id, auth.userId);
  if (!runId) {
    return NextResponse.json({ error: "A run is already in progress for this session.", code: errorCodeFor(409) }, { status: 409 });
  }

  if (prepareOnly) {
    const selected = await AutoApplyJobCandidateModel.countDocuments({ sessionId: id, userId: auth.userId, status: "selected" });
    if (!selected) {
      await session.updateOne({ $set: { "run.phase": "idle", "run.message": "Select at least one role to prepare", "run.updatedAt": new Date(), status: "review" } });
      return NextResponse.json({ error: "Select at least one role first.", code: errorCodeFor(400) }, { status: 400 });
    }
    after(async () => {
      const stopHeartbeat = startHeartbeat(id, runId);
      try {
        await preparePending({ sessionId: id, userId: auth.userId, runId });
      } finally {
        stopHeartbeat();
      }
    });
  } else {
    after(async () => {
      await runPipeline({ sessionId: id, userId: auth.userId, runId });
    });
  }
  return NextResponse.json({ started: true }, { status: 202 });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
