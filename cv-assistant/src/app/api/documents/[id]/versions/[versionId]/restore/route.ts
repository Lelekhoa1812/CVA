import { NextResponse, type NextRequest } from "next/server";
import { answer } from "@/lib/documents/http";
import { restoreVersion } from "@/lib/documents/service";
import { withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; versionId: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  return withSession(req, ({ userId }) => answer(async () => {
    const { id, versionId } = await params;
    return NextResponse.json(await restoreVersion(userId, id, versionId), { status: 201 });
  }));
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
