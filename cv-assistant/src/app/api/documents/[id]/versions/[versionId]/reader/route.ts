import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { getReaderView } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";
import { modelRateLimit } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string; versionId: string }> };

/** The text application software would read from this version's PDF. */
export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const limited = await modelRateLimit(userId, "document-reader", 30);
    if (limited) return limited;
    const { id, versionId } = await params;
    return NextResponse.json(await getReaderView(userId, id, versionId));
  }));
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
