import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { duplicateDocument } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => NextResponse.json(await duplicateDocument(userId, (await params).id), { status: 201 })));
}
