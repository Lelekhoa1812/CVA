import type { NextRequest } from "next/server";
import { answer, attachment } from "@/lib/documents/http";
import { getPdf } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; versionId: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id, versionId } = await params;
    const { pdf, filename } = await getPdf(userId, id, versionId);
    return attachment(pdf, filename, "application/pdf", req.nextUrl.searchParams.has("view"));
  }));
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
