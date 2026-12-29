import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { compareVersions, getDocument } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** All versions, or with ?from=&to= what differs between two of them. */
export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id } = await params;
    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");
    if (from && to) return NextResponse.json({ comparison: await compareVersions(userId, id, from, to) });
    return NextResponse.json({ versions: (await getDocument(userId, id)).document.versions });
  }));
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
