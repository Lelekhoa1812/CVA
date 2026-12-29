import { NextResponse, type NextRequest } from "next/server";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, withSession } from "@/lib/http/route";
import { InvalidHistoryCursor, listFound, listTracked, listJobHistory, newJobSchema, trackJob } from "@/lib/jobs/tracker";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (req: NextRequest) => withSession(req, async (auth) => {
  const history = req.nextUrl.searchParams.get("history");
  if (history === "1") {
    const rawScope = req.nextUrl.searchParams.get("scope") || "tracked";
    if (!["tracked", "offers"].includes(rawScope)) return badRequest("Choose tracked or offers.");
    try { return NextResponse.json(await listJobHistory(auth.userId, rawScope as "tracked" | "offers", req.nextUrl.searchParams.get("cursor") || undefined)); }
    catch (error) { if (error instanceof InvalidHistoryCursor) return badRequest("That job history page could not be read. Reload and try again."); throw error; }
  }
  return NextResponse.json({ jobs: await (req.nextUrl.searchParams.get("scope") === "found" ? listFound(auth.userId) : listTracked(auth.userId)) });
});

export const POST = (req: NextRequest) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 200_000 });
  if (!body.ok) return body.response;
  const parsed = newJobSchema.safeParse(body.data);
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message || "Check the job details.");
  const { job, already } = await trackJob(auth.userId, parsed.data);
  return NextResponse.json({ job, already }, { status: already ? 200 : 201 });
});

export const PUT = notAllowed("GET, POST");
export const PATCH = notAllowed("GET, POST");
export const DELETE = notAllowed("GET, POST");
