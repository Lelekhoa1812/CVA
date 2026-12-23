import { NextResponse, type NextRequest } from "next/server";
import { limitTurns, readUpload } from "@/lib/documents/http";
import { describeLook, LookError } from "@/lib/documents/look";
import { PICTURE_BYTES } from "@/lib/documents/photo";
import { withSession } from "@/lib/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** Describes the look of an uploaded picture or PDF in words. Nothing is stored. */
export async function POST(req: NextRequest) {
  return withSession(req, async ({ userId }) => {
    const limited = limitTurns(userId);
    if (limited) return limited;
    const file = await readUpload(req, PICTURE_BYTES);
    if (!file) return NextResponse.json({ error: "Use a PDF, or a JPEG or PNG picture up to 4 MB." }, { status: 413 });
    if (!file.length) return NextResponse.json({ error: "Choose a file first." }, { status: 400 });
    try {
      return NextResponse.json({ look: await describeLook(file, req.signal) });
    } catch (error) {
      if (error instanceof LookError) return NextResponse.json({ error: error.message }, { status: 422 });
      throw error;
    }
  });
}
