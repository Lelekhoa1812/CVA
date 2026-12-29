import { NextResponse, type NextRequest } from "next/server";
import { withSession } from "@/lib/http/route";
import { listSaved } from "@/lib/search/alerts";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Earlier searches, newest first, one per distinct set of terms, each with its alert if it has one. */
export const GET = (req: NextRequest) => withSession(req, async (auth) => NextResponse.json({ searches: await listSaved(auth.userId) }));

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
