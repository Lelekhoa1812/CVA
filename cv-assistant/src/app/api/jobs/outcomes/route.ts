import { NextResponse, type NextRequest } from "next/server";
import { withSession } from "@/lib/http/route";
import { loadOutcomes } from "@/lib/jobs/outcomes";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Replies and interviews counted by resume and by job board, for this account only. */
export const GET = (req: NextRequest) => withSession(req, async (auth) => NextResponse.json(await loadOutcomes(auth.userId)));

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
