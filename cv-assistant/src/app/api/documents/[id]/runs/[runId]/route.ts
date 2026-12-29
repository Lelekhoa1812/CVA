import { NextResponse, type NextRequest } from "next/server";
import { answer, continueRun } from "@/lib/documents/http";
import { getRun } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Params = { params: Promise<{ id: string; runId: string }> };

/** Progress. If the worker has stopped, this request takes over from the last saved step. */
export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id, runId } = await params;
    const { turn, resume } = await getRun(userId, id, runId);
    if (resume) continueRun(runId);
    return NextResponse.json({ turn });
  }));
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
