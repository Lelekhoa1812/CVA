import { modelRateLimit } from "@/lib/rate-limit";
import { withAiBudget } from "@/lib/ai";
import { NextRequest, NextResponse } from "next/server";
import { getAuthFromCookies } from "@/lib/auth";
import { isValidObjectId } from "mongoose";
import { getLeadDetail } from "@/lib/career/control-room";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 60;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ leadId: string }> },
) {
  const auth = getAuthFromCookies(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = modelRateLimit(auth.userId, "lead", 60);
  if (limited) return limited;

  const { leadId } = await context.params;
  if (!isValidObjectId(leadId)) return NextResponse.json({ error: "Lead not found." }, { status: 404 });

  try {
    const detail = await withAiBudget(25_000, () => getLeadDetail(auth.userId, leadId));
    return NextResponse.json(detail);
  } catch {
    // Internal error text (database cast errors, model errors) is not returned to the client.
    return NextResponse.json({ error: "Lead not found." }, { status: 404 });
  }
}
