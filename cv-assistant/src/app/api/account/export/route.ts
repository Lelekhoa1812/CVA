import type { NextRequest } from "next/server";
import { exportAccount } from "@/lib/account/data";
import { withSession } from "@/lib/http/route";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = (req: NextRequest) => withSession(req, async (auth) => {
  const limited = tooManyRequests(await rateLimit(`export:${auth.userId}`, 5, 60 * 60_000));
  if (limited) return limited;
  const chunks = exportAccount(auth.userId);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    async cancel() { await chunks.return(undefined); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="cv-assistant-data.json"', "Cache-Control": "no-store" } });
});

export const POST = notAllowed("GET");
export const PUT = notAllowed("GET");
export const PATCH = notAllowed("GET");
export const DELETE = notAllowed("GET");
