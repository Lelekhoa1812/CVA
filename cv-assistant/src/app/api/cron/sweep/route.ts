import { after, NextResponse, type NextRequest } from "next/server";
import { isCronRequest } from "@/lib/cron/auth";
import { sweep } from "@/lib/cron/sweep";
import { reportFailure } from "@/lib/report";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called by the schedule in vercel.json, and by a function that ran out of time. It answers at once and works afterwards. */
export async function GET(req: NextRequest) {
  if (!isCronRequest(req.headers)) return NextResponse.json({ error: "Not allowed.", code: errorCodeFor(401) }, { status: 401 });
  after(() => sweep().catch((error: unknown) => reportFailure("sweep", error)));
  return NextResponse.json({ started: true }, { status: 202 });
}

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
