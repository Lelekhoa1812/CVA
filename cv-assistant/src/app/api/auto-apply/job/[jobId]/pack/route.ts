import { NextRequest, NextResponse } from "next/server";
import { buildAutofillPack, packToText } from "@/lib/auto-apply/pack";
import { draftMatchesApproval } from "@/lib/auto-apply/approved-content";
import type { DraftAnswer } from "@/lib/auto-apply/questions";
import { isAuthPayload, loadOwnedDraftByJob, loadOwnedJob, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { normalizeStage } from "@/lib/auto-apply/state";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, context: { params: Promise<{ jobId: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const { jobId } = await context.params;
  const job = await loadOwnedJob(auth.userId, jobId);
  if (!job) return NextResponse.json({ error: "Application not found.", code: errorCodeFor(404) }, { status: 404 });
  const stage = normalizeStage(job.status);
  if (stage !== "approved" && stage !== "applied") {
    return NextResponse.json({ error: "Approve this application before opening it.", code: errorCodeFor(409) }, { status: 409 });
  }
  const draft = await loadOwnedDraftByJob(auth.userId, jobId);
  if (!draft) return NextResponse.json({ error: "No prepared application.", code: errorCodeFor(404) }, { status: 404 });
  if (stage === "approved" && !draftMatchesApproval(draft)) {
    return NextResponse.json({ error: "This application changed after it was approved. Review and approve it again.", code: errorCodeFor(409) }, { status: 409 });
  }
  const pack = buildAutofillPack({
    title: job.title,
    company: job.company,
    applyUrl: draft.applyUrl || job.applyUrl,
    provider: job.ats?.provider || "",
    answers: (draft.answers || []) as unknown as DraftAnswer[],
    coverLetter: draft.coverLetterText,
  });
  return NextResponse.json({ pack, text: packToText(pack), applyUrl: pack.job.applyUrl });
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
