import type { NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { getPdf } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; versionId: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id, versionId } = await params;
    const { pdf, filename } = await getPdf(userId, id, versionId);
    const plain = filename.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
    const kind = req.nextUrl.searchParams.has("view") ? "inline" : "attachment";
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Length": String(pdf.length), "Content-Disposition": `${kind}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(filename)}`, "Cache-Control": "private, no-store" },
    });
  }));
}
