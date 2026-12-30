import { NextResponse, type NextRequest } from "next/server";
import { answer, continueRun, limitTurns } from "@/lib/documents/http";
import { messageSchema, startTurn } from "@/lib/documents/service";
import { readJsonBody } from "@/lib/http/json";
import { withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const limited = await limitTurns(userId);
    if (limited) return limited;
    const body = await readJsonBody(req, { maxBytes: 24_000, schema: messageSchema });
    if (!body.ok) return body.response;
    const { runId } = await startTurn(userId, (await params).id, body.data.instruction);
    continueRun(runId);
    return NextResponse.json({ runId }, { status: 202 });
  }));
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
