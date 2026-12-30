import { boundedJson } from "@/lib/http/json";
import { modelRateLimit } from "@/lib/rate-limit";
import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { agentApplySession, agentModeFor } from "@/lib/auto-apply/agent-run";
import { agentAvailable, requestAgentRun } from "@/lib/auto-apply/worker";
import { expireStaleApprovals, STALE_VERSION_REASON } from "@/lib/auto-apply/session-version";
import { isAuthPayload, loadOwnedSession, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { autoApplyFiltersSchema } from "@/lib/auto-apply/types";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({ force: z.boolean().optional() });

/** Starts the local agent on every approved application of the session, in the session's apply mode, and returns at once. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const limited = await modelRateLimit(auth.userId, 'agent', 6);
  if (limited) return limited;
  const { id } = await context.params;
  const session = await loadOwnedSession(auth.userId, id);
  if (!session) return NextResponse.json({ error: "Session not found.", code: errorCodeFor(404) }, { status: 404 });
  const { where } = await agentAvailable(auth.userId);
  if (!where) return NextResponse.json({ error: "The application agent is not running on your computer. Start it, then try again.", code: errorCodeFor(409) }, { status: 409 });
  // "Check" is the floor: a session set to manual still lets the applicant ask the agent to fill and verify.
  const mode = agentModeFor(autoApplyFiltersSchema.parse(session.filters || {}).applyMode) || "check";
  // An approval given before a password change or sign-out everywhere goes back to review. Starting the agent never re-approves it.
  const expired = await expireStaleApprovals(id, auth.userId);
  const approved = await AutoApplyJobCandidateModel.countDocuments({ sessionId: id, userId: auth.userId, status: "approved" });
  if (!approved) return NextResponse.json({ error: expired ? STALE_VERSION_REASON : "Approve at least one application first.", code: errorCodeFor(409) }, { status: 409 });
  const parsed = bodySchema.safeParse(await boundedJson(req, {}));
  const run = { sessionId: id, userId: auth.userId, mode, force: parsed.success ? parsed.data.force : false };
  // Pressing this after Stop means start again.
  if (session.run?.phase === "cancelled") await session.updateOne({ $set: { "run.phase": "done", "run.message": "", "run.updatedAt": new Date() } });
  if (where === "here") after(() => agentApplySession(run));
  else await requestAgentRun(run);
  return NextResponse.json({ started: true, mode, approved }, { status: 202 });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
