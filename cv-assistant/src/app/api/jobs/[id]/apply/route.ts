import { after, NextResponse, type NextRequest } from "next/server";
import { applyForTrackedJob } from "@/lib/auto-apply/tracked-job";
import { readJsonBody } from "@/lib/http/json";
import { notFound, withSession } from "@/lib/http/route";
import { modelRateLimit } from "@/lib/rate-limit";
import { reportFailure } from "@/lib/report";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** "Apply for me" on one job. Answers at once with where the application is; the writing carries on after the response. */
export const POST = (req: NextRequest, context: { params: Promise<{ id: string }> }) => withSession(req, async (auth) => {
  const limited = await modelRateLimit(auth.userId, "prepare", 10);
  if (limited) return limited;
  const body = await readJsonBody(req, { maxBytes: 1_000 });
  if (!body.ok) return body.response;
  const started = await applyForTrackedJob(auth.userId, (await context.params).id, { anyway: (body.data as { anyway?: unknown } | null)?.anyway === true });
  if (!started) return notFound("Job");
  if (!started.ok) return NextResponse.json({ error: started.error, code: started.code }, { status: started.code === "no_link" || started.code === "profile" ? 422 : 409 });
  const { sessionId, jobId, work } = started;
  if (work) after(() => work().catch((error) => reportFailure("apply-tracked-job", error)));
  return NextResponse.json({ sessionId, jobId });
});

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
