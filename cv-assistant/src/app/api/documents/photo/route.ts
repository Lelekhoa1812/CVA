import { NextResponse, type NextRequest } from "next/server";
import { deletePhoto, PICTURE_BYTES, PICTURE_PROBLEM, readPhoto, savePhoto } from "@/lib/documents/photo";
import { readUpload } from "@/lib/documents/http";
import { withSession } from "@/lib/http/route";
import { modelRateLimit } from "@/lib/rate-limit";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The person's one photo. It is only ever shown to them and printed on their own pages. */
export async function GET(req: NextRequest) {
  return withSession(req, async ({ userId }) => {
    const image = await readPhoto(userId);
    if (!image) return new Response(null, { status: 204 });
    return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/jpeg", "Content-Length": String(image.length), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  });
}
export async function PUT(req: NextRequest) {
  return withSession(req, async ({ userId }) => {
    const limited = await modelRateLimit(userId, "photo", 10);
    if (limited) return limited;
    const file = await readUpload(req, PICTURE_BYTES);
    if (!file) return NextResponse.json({ error: PICTURE_PROBLEM, code: errorCodeFor(413) }, { status: 413 });
    if (!file.length) return NextResponse.json({ error: "Choose a file first.", code: errorCodeFor(400) }, { status: 400 });
    if (!(await savePhoto(userId, file))) return NextResponse.json({ error: `That file could not be used. ${PICTURE_PROBLEM} It must be at least 150 pixels on each side.`, code: errorCodeFor(422) }, { status: 422 });
    return NextResponse.json({ saved: true });
  });
}
export async function DELETE(req: NextRequest) {
  return withSession(req, async ({ userId }) => { await deletePhoto(userId); return NextResponse.json({ deleted: true }); });
}

export const POST = notAllowed("GET, PUT, DELETE");
export const PATCH = notAllowed("GET, PUT, DELETE");
