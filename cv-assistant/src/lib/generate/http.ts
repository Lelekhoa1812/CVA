import { NextResponse } from "next/server";
import { readJsonBody, type JsonObject, type JsonResult } from "@/lib/http/json";
import { errorCodeFor } from "@/lib/http/error";

/** Shares the body limit while leaving each route's missing-input validation in place. */
export async function readGenerationBody(req: Request): Promise<JsonResult<JsonObject>> {
  const body = await readJsonBody<JsonObject>(req, { maxBytes: 100_000 });
  if (body.ok) return body;
  if (body.response.status === 413) {
    return { ok: false, response: NextResponse.json({ error: "Request too large", code: errorCodeFor(413) }, { status: 413 }) };
  }
  return { ok: true, data: null };
}
