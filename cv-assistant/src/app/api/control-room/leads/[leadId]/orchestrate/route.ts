import { withAiBudget } from "@/lib/ai";
import { NextRequest, NextResponse } from "next/server";
import { getAuthFromCookies } from "@/lib/auth";
import { isValidObjectId } from "mongoose";
import { orchestrateLead } from "@/lib/career/workflow";
import { modelRateLimit } from "@/lib/rate-limit";

// One orchestration per lead at a time: a second click while one runs would duplicate fetches, model calls and stored artifacts.
const inFlight = new Set<string>();

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 120;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ leadId: string }> },
) {
  const auth = getAuthFromCookies(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { leadId } = await context.params;
  if (!isValidObjectId(leadId)) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
  const limited = modelRateLimit(auth.userId, "orchestrate", 12);
  if (limited) return limited;
  const key = `${auth.userId}:${leadId}`;
  if (inFlight.has(key)) return NextResponse.json({ error: "This lead is already being analysed." }, { status: 409 });
  inFlight.add(key);

  try {
    const detail = await withAiBudget(100_000, () => orchestrateLead(auth.userId, leadId));
    return NextResponse.json(detail);
  } catch (error) {
    const notFound = error instanceof Error && /not found/i.test(error.message);
    return NextResponse.json(
      { error: notFound ? "Lead not found." : "Unable to analyse this lead right now. Please try again." },
      { status: notFound ? 404 : 500 },
    );
  } finally {
    inFlight.delete(key);
  }
}
