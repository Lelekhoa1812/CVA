import { NextRequest, NextResponse } from "next/server";
import { isAuthPayload, loadOwnedJob, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The resume this application will send, exactly as it was fixed when the application was prepared. */
export async function GET(req: NextRequest, context: { params: Promise<{ jobId: string }> }) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const job = await loadOwnedJob(auth.userId, (await context.params).jobId);
  const draft = job ? await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: job._id, userId: auth.userId }).select("+resumePdf resumeHtml") : null;
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (draft?.resumePdf?.length) return new NextResponse(new Uint8Array(draft.resumePdf), { headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="resume.pdf"' } });
  if (draft?.resumeHtml) return new NextResponse(draft.resumeHtml, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'" } });
  return NextResponse.json({ error: "This application has no resume yet. Use Re-prepare.", code: errorCodeFor(404) }, { status: 404 });
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
