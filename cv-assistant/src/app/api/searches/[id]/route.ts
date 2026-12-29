import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { notFound, withSession } from "@/lib/http/route";
import { MAX_ALERTS } from "@/lib/search/alert-limits";
import { setAlert } from "@/lib/search/alerts";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ alert: z.boolean() }).strict();

/** Switches alerts for one saved search on or off. */
export const PATCH = (req: NextRequest, context: { params: Promise<{ id: string }> }) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 1_000, schema });
  if (!body.ok) return body.response;
  const result = await setAlert(auth.userId, (await context.params).id, body.data.alert);
  if (result === "missing") return notFound("Search");
  if (result === "full") return NextResponse.json({ error: `You can have alerts on ${MAX_ALERTS} searches. Switch one off first.`, code: errorCodeFor(409) }, { status: 409 });
  return NextResponse.json({ ok: true });
});

export const GET = notAllowed("PATCH");
export const POST = notAllowed("PATCH");
export const PUT = notAllowed("PATCH");
export const DELETE = notAllowed("PATCH");
