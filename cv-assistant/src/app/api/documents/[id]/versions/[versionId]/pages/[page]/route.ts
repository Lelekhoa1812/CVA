import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { pdfToImages } from "@/lib/documents/pdf-read";
import { getPdf } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; versionId: string; page: string }> };

/** A picture of one page, drawn from the saved PDF. A version never changes, so the browser may keep it. */
export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id, versionId, page } = await params;
    const number = /^[1-9]$/.test(page) ? Number(page) : 0;
    const { pdf } = await getPdf(userId, id, versionId);
    const [image] = number ? await pdfToImages(pdf, number) : [];
    if (!image) return NextResponse.json({ error: "Page not found.", code: errorCodeFor(404) }, { status: 404 });
    return new Response(new Uint8Array(image.png), { headers: { "Content-Type": "image/png", "Content-Length": String(image.png.length), "Cache-Control": "private, max-age=86400, immutable", Vary: "Cookie" } });
  }));
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
