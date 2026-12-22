import { NextResponse, type NextRequest } from "next/server";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, withSession } from "@/lib/http/route";
import { listFound, listTracked, newJobSchema, trackJob } from "@/lib/jobs/tracker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (req: NextRequest) => withSession(req, async (auth) =>
  NextResponse.json({ jobs: await (req.nextUrl.searchParams.get("scope") === "found" ? listFound(auth.userId) : listTracked(auth.userId)) }));

export const POST = (req: NextRequest) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 200_000 });
  if (!body.ok) return body.response;
  const parsed = newJobSchema.safeParse(body.data);
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message || "Check the job details.");
  const { job, already } = await trackJob(auth.userId, parsed.data);
  return NextResponse.json({ job, already }, { status: already ? 200 : 201 });
});
