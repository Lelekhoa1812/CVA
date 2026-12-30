import { boundedJson } from "@/lib/http/json";
import { modelRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAgentEnabled } from "@/lib/auto-apply/agent";
import { agentApplyJob } from "@/lib/auto-apply/agent-run";
import { isAuthPayload, loadOwnedJob, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({ mode: z.enum(["check", "submit"]).default("check"), force: z.boolean().optional() });

/** Runs the local apply agent on one approved application and waits for it. Submitting needs the session's apply mode to allow it. */
export async function POST(req: NextRequest, context: { params: Promise<{ jobId: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const limited = await modelRateLimit(auth.userId, 'agent', 6);
  if (limited) return limited;
  if (!isAgentEnabled()) return NextResponse.json({ error: "The local apply agent is not enabled on this server.", code: errorCodeFor(404) }, { status: 404 });
  const { jobId } = await context.params;
  if (!(await loadOwnedJob(auth.userId, jobId))) return NextResponse.json({ error: "Application not found.", code: errorCodeFor(404) }, { status: 404 });
  const parsed = bodySchema.safeParse(await boundedJson(req, {}));
  if (!parsed.success) return NextResponse.json({ error: "Invalid agent request.", code: errorCodeFor(400) }, { status: 400 });
  const outcome = await agentApplyJob({ jobId, userId: auth.userId, mode: parsed.data.mode, force: parsed.data.force, signal: req.signal });
  return NextResponse.json({ outcome });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
