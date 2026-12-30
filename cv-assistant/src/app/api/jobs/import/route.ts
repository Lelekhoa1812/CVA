import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, withSession } from "@/lib/http/route";
import { importJob } from "@/lib/jobs/import-link";
import { modelRateLimit } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const schema = z.object({ url: z.string().trim().max(2_000).refine((value) => !value || /^https:\/\/[^\s/]+\.[^\s]+/i.test(value)).default(""), text: z.string().max(40_000).default("") }).refine((value) => value.url || value.text.trim().length >= 40);

/** Reads a job from a link or pasted text and returns what it found. Nothing is saved until the person confirms it. */
export const POST = (req: NextRequest) => withSession(req, async (auth) => {
  const limited = await modelRateLimit(auth.userId, "job-import", 12);
  if (limited) return limited;
  const body = await readJsonBody(req, { maxBytes: 200_000 });
  if (!body.ok) return body.response;
  const parsed = schema.safeParse(body.data);
  if (!parsed.success) return badRequest("Add a link that starts with https://, or paste the job description.");
  return NextResponse.json(await importJob(parsed.data, AbortSignal.any([req.signal, AbortSignal.timeout(50_000)])));
});

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
