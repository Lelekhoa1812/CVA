import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { withSession } from "@/lib/http/route";
import { listNew, markSeen } from "@/lib/search/alerts";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = z.string().regex(/^[0-9a-f]{24}$/i);
const schema = z.object({ seen: z.array(z.object({ id, jobIds: z.array(id).max(200) })).max(20) }).strict();

export const GET = (req: NextRequest) => withSession(req, async (auth) => NextResponse.json({ searches: await listNew(auth.userId) }));

/** The page reports which jobs it showed, and those stop counting as new. */
export const POST = (req: NextRequest) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 60_000, schema });
  if (!body.ok) return body.response;
  await markSeen(auth.userId, body.data.seen);
  return NextResponse.json({ ok: true });
});

export const PUT = notAllowed("GET, POST");
export const PATCH = notAllowed("GET, POST");
export const DELETE = notAllowed("GET, POST");
