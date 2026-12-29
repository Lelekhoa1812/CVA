import { NextRequest, NextResponse } from "next/server";
import { logAutoApplyEvent } from "@/lib/auto-apply/persistence";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { isAuthPayload, loadOwnedSession, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { id } = await context.params;
  const session = await loadOwnedSession(auth.userId, id);
  if (!session) return NextResponse.json({ error: "Session not found.", code: errorCodeFor(404) }, { status: 404 });
  // With nothing at work there is no run left to report that it stopped.
  const working = ["searching", "scoring", "preparing"].includes(session.run?.phase || "") || Boolean(await AutoApplyJobCandidateModel.exists({ userId: auth.userId, sessionId: id, "agent.running": true }));
  await session.updateOne({ $set: working ? { "run.phase": "cancelled", "run.message": "Stopping", "run.updatedAt": new Date() } : { "run.phase": "idle", "run.message": "Stopped", "run.updatedAt": new Date(), status: "stopped" } });
  await logAutoApplyEvent({ userId: auth.userId, sessionId: id, type: "run_cancel_requested", message: "Stop requested." });
  return NextResponse.json({ cancelled: true });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
