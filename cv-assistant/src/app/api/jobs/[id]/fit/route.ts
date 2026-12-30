import { NextResponse, type NextRequest } from "next/server";
import { withAiBudget } from "@/lib/ai";
import { notFound, withSession } from "@/lib/http/route";
import { assessFit } from "@/lib/jobs/fit";
import { findJob } from "@/lib/jobs/tracker";
import { modelRateLimit } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = (req: NextRequest, context: { params: Promise<{ id: string }> }) => withSession(req, async (auth) => {
  const limited = await modelRateLimit(auth.userId, "fit", 12);
  if (limited) return limited;
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  return NextResponse.json({ fit: await withAiBudget(100_000, () => assessFit(auth.userId, String(job._id))) });
});

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
