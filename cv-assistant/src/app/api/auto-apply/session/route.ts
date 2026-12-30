import { boundedJson } from "@/lib/http/json";
import { modelRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { createAutoApplySessionSchema } from "@/lib/auto-apply/types";
import { createSessionWithSnapshot } from "@/lib/auto-apply/persistence";
import { ownedResumeId } from "@/lib/auto-apply/resume-choice";
import { isAuthPayload, requireAutoApplyAuth } from "@/lib/auto-apply/routes";
import { connectToDatabase } from "@/lib/db";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;

  await connectToDatabase();
  const sessions = await AutoApplySessionModel.find({ userId: auth.userId })
    .sort({ updatedAt: -1 })
    .limit(20)
    .lean();
  return NextResponse.json({ sessions });
}

export async function POST(req: NextRequest) {
  const auth = await requireAutoApplyAuth(req);
  if (!isAuthPayload(auth)) return auth;
  const limited = await modelRateLimit(auth.userId, 'session', 20);
  if (limited) return limited;

  const parsed = createAutoApplySessionSchema.safeParse(await boundedJson(req));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid Auto Apply session payload.", code: errorCodeFor(400) },
      { status: 400 });
  }

  await connectToDatabase();
  const session = await createSessionWithSnapshot({
    userId: auth.userId,
    ...parsed.data,
    filters: { ...parsed.data.filters, resumeDocumentId: await ownedResumeId(auth.userId, parsed.data.filters.resumeDocumentId) },
  });

  return NextResponse.json({ session });
}

export const PUT = notAllowed("GET, POST");
export const PATCH = notAllowed("GET, POST");
export const DELETE = notAllowed("GET, POST");
