import { modelRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { autoApproveReady } from "@/lib/auto-apply/approval";
import { prepareJobById } from "@/lib/auto-apply/engine";
import { isAuthPayload, loadOwnedJob, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest, context: { params: Promise<{ jobId: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const limited = await modelRateLimit(auth.userId, 'prepare', 10);
  if (limited) return limited;
  const { jobId } = await context.params;
  const job = await loadOwnedJob(auth.userId, jobId);
  if (!job) return NextResponse.json({ error: "Application not found.", code: errorCodeFor(404) }, { status: 404 });
  if (job.status === "applied" || job.status === "approved") {
    return NextResponse.json({ error: "This application is already approved. Unapprove it before re-preparing.", code: errorCodeFor(409) }, { status: 409 });
  }
  const outcome = await prepareJobById({ jobId, userId: auth.userId });
  if (outcome === "busy") return NextResponse.json({ error: "This application is already being prepared.", code: errorCodeFor(409) }, { status: 409 });
  if (outcome === "failed") return NextResponse.json({ error: "Preparation failed. Try again in a moment.", code: errorCodeFor(502), outcome }, { status: 502 });
  // A re-prepared draft goes through the same auto-approve rule as a fresh run.
  if (outcome === "prepared") await autoApproveReady({ sessionId: job.sessionId.toString(), userId: auth.userId }).catch(() => undefined);
  return NextResponse.json({ outcome });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
