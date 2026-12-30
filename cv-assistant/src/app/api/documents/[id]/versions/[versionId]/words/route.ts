import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { editWords, getWords, wordsSchema } from "@/lib/documents/service";
import { readJsonBody } from "@/lib/http/json";
import { withSession } from "@/lib/http/route";
import { modelRateLimit } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Params = { params: Promise<{ id: string; versionId: string }> };

/** The lines of this version that can be changed by hand. */
export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id, versionId } = await params;
    return NextResponse.json(await getWords(userId, id, versionId));
  }));
}

/** Prints the changed lines in the same design, as a new version. */
export async function POST(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const limited = await modelRateLimit(userId, "document-words", 20);
    if (limited) return limited;
    const body = await readJsonBody(req, { maxBytes: 200_000, schema: wordsSchema });
    if (!body.ok) return body.response;
    const { id, versionId } = await params;
    return NextResponse.json(await editWords(userId, id, versionId, body.data.edits), { status: 201 });
  }));
}

export const PUT = notAllowed("GET, POST");
export const PATCH = notAllowed("GET, POST");
export const DELETE = notAllowed("GET, POST");
