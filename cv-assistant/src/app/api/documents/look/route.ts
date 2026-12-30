import { NextResponse, type NextRequest } from "next/server";
import { limitTurns, readUpload } from "@/lib/documents/http";
import { describeLook, LookError } from "@/lib/documents/look";
import { PICTURE_BYTES } from "@/lib/documents/photo";
import { withSession } from "@/lib/http/route";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** Describes the look of an uploaded picture or PDF in words. Nothing is stored. */
export async function POST(req: NextRequest) {
  return withSession(req, async ({ userId }) => {
    const limited = await limitTurns(userId);
    if (limited) return limited;
    const file = await readUpload(req, PICTURE_BYTES);
    if (!file) return NextResponse.json({ error: "Use a PDF, or a JPEG or PNG picture up to 4 MB.", code: errorCodeFor(413) }, { status: 413 });
    if (!file.length) return NextResponse.json({ error: "Choose a file first.", code: errorCodeFor(400) }, { status: 400 });
    try {
      return NextResponse.json({ look: await describeLook(file, req.signal) });
    } catch (error) {
      if (error instanceof LookError) return NextResponse.json({ error: error.message, code: errorCodeFor(422) }, { status: 422 });
      throw error;
    }
  });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
