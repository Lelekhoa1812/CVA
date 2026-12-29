import type { NextRequest } from "next/server";
import { badRequest, notFound, withSession } from "@/lib/http/route";
import { buildIcs, CALENDAR_KINDS, calendarEvent } from "@/lib/jobs/calendar";
import { findJob } from "@/lib/jobs/tracker";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A calendar file for one follow-up or interview date of the person's own job. */
export const GET = (req: NextRequest, context: { params: Promise<{ id: string }> }) => withSession(req, async (auth) => {
  const kind = CALENDAR_KINDS.find((value) => value === req.nextUrl.searchParams.get("event"));
  if (!kind) return badRequest("Choose the follow-up or the interview.");
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const event = calendarEvent(job, kind);
  if (!event) return notFound(kind === "interview" ? "Interview date" : "Follow-up date");
  const name = `${kind} ${job.title} ${job.company}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  return new Response(buildIcs(event), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.ics"`, "Cache-Control": "private, no-store" } });
});

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
