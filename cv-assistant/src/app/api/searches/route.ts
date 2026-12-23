import { NextResponse, type NextRequest } from "next/server";
import { withSession } from "@/lib/http/route";
import { listSaved } from "@/lib/search/alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Earlier searches, newest first, one per distinct set of terms, each with its alert if it has one. */
export const GET = (req: NextRequest) => withSession(req, async (auth) => NextResponse.json({ searches: await listSaved(auth.userId) }));
