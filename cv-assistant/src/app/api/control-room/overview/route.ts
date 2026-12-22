import { modelRateLimit } from "@/lib/rate-limit";
import { withAiBudget } from "@/lib/ai";
import { NextRequest, NextResponse } from "next/server";
import { getAuthFromCookies } from "@/lib/auth";
import { getControlRoomOverview } from "@/lib/career/control-room";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const auth = getAuthFromCookies(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = modelRateLimit(auth.userId, "overview", 40);
  if (limited) return limited;

  const overview = await withAiBudget(20_000, () => getControlRoomOverview(auth.userId));
  return NextResponse.json(overview);
}
