import { NextResponse, type NextRequest } from "next/server";
import { answer, continueRun } from "@/lib/documents/http";
import { deleteDocument, getDocument, renameDocument, renameSchema } from "@/lib/documents/service";
import { readJsonBody } from "@/lib/http/json";
import { withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

/** Opening a document also picks up a run that stopped part way. */
export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { document, resumeRunId } = await getDocument(userId, (await params).id);
    if (resumeRunId) continueRun(resumeRunId);
    return NextResponse.json({ document });
  }));
}

export async function PATCH(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const body = await readJsonBody(req, { maxBytes: 4_000, schema: renameSchema });
    if (!body.ok) return body.response;
    return NextResponse.json({ document: await renameDocument(userId, (await params).id, body.data.title) });
  }));
}

export async function DELETE(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    await deleteDocument(userId, (await params).id);
    return NextResponse.json({ deleted: true });
  }));
}

export const POST = notAllowed("GET, PATCH, DELETE");
export const PUT = notAllowed("GET, PATCH, DELETE");
