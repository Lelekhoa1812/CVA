import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { pinSchema, pinVersion } from "@/lib/documents/service";
import { readJsonBody } from "@/lib/http/json";
import { withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; versionId: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const body = await readJsonBody(req, { maxBytes: 1_000, schema: pinSchema });
    if (!body.ok) return body.response;
    const { id, versionId } = await params;
    await pinVersion(userId, id, versionId, body.data.pinned);
    return NextResponse.json({ pinned: body.data.pinned });
  }));
}

export const GET = notAllowed("PATCH");
export const POST = notAllowed("PATCH");
export const PUT = notAllowed("PATCH");
export const DELETE = notAllowed("PATCH");
