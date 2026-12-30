import type { NextRequest } from "next/server";
import { answer, attachment } from "@/lib/documents/http";
import { getCopy } from "@/lib/documents/service";
import { badRequest, withSession } from "@/lib/http/route";
import { modelRateLimit } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const TYPES = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", plain: "application/pdf" } as const;
type Params = { params: Promise<{ id: string; versionId: string }> };

/** ?as=docx for Word, ?as=plain for a one-column PDF. */
export async function GET(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const format = req.nextUrl.searchParams.get("as");
    if (format !== "docx" && format !== "plain") return badRequest("Choose Word or one-column PDF.");
    const limited = await modelRateLimit(userId, "document-copy", 20);
    if (limited) return limited;
    const { id, versionId } = await params;
    const { file, filename } = await getCopy(userId, id, versionId, format);
    return attachment(file, filename, TYPES[format]);
  }));
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
