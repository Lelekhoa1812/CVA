import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { cancelRun } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; runId: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id, runId } = await params;
    return NextResponse.json({ turn: await cancelRun(userId, id, runId) });
  }));
}
