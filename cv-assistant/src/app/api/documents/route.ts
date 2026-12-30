import { NextResponse, type NextRequest } from "next/server";
import { answer, continueRun, limitTurns } from "@/lib/documents/http";
import { createDocument, createSchema, listDocuments, stoppedRuns } from "@/lib/documents/service";
import { readJsonBody } from "@/lib/http/json";
import { withSession } from "@/lib/http/route";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  return withSession(req, ({ userId }) => answer(async () => {
    const leadId = req.nextUrl.searchParams.get("leadId") || undefined;
    if (leadId && !/^[0-9a-f]{24}$/i.test(leadId)) return NextResponse.json({ error: "That job is not valid.", code: errorCodeFor(400) }, { status: 400 });
    const [documents, stopped] = await Promise.all([listDocuments(userId, leadId), stoppedRuns(userId)]);
    stopped.forEach(continueRun);
    return NextResponse.json({ documents });
  }));
}

export async function POST(req: NextRequest) {
  return withSession(req, ({ userId }) => answer(async () => {
    const limited = await limitTurns(userId);
    if (limited) return limited;
    const body = await readJsonBody(req, { maxBytes: 120_000, schema: createSchema });
    if (!body.ok) return body.response;
    const created = await createDocument(userId, body.data);
    continueRun(created.runId);
    return NextResponse.json(created, { status: 201 });
  }));
}

export const PUT = notAllowed("GET, POST");
export const PATCH = notAllowed("GET, POST");
export const DELETE = notAllowed("GET, POST");
