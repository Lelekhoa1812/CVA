import { NextResponse, type NextRequest } from "next/server";
import type { ZodType } from "zod";

// Motivation vs Logic:
// Motivation: many routes called `await req.json()` bare, so malformed or oversized bodies and a literal `null` became unhandled 500s.
// Logic: one reader that enforces a byte cap, returns 400/413 for bad input, and optionally validates with a zod schema.

export type JsonResult<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- routes validate each field they read
export type JsonObject = any;

export const DEFAULT_JSON_LIMIT_BYTES = 1_000_000;

export async function readJsonBody<T = unknown>(
  req: NextRequest | Request,
  options: { maxBytes?: number; schema?: ZodType<T> } = {},
): Promise<JsonResult<T>> {
  const maxBytes = options.maxBytes ?? DEFAULT_JSON_LIMIT_BYTES;
  const declared = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, response: NextResponse.json({ error: "Request body is too large." }, { status: 413 }) };
  }
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Could not read the request body." }, { status: 400 }) };
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return { ok: false, response: NextResponse.json({ error: "Request body is too large." }, { status: 413 }) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }) };
  }
  if (parsed === null || typeof parsed !== "object") {
    return { ok: false, response: NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 }) };
  }
  if (options.schema) {
    const result = options.schema.safeParse(parsed);
    if (!result.success) {
      return { ok: false, response: NextResponse.json({ error: "Invalid request.", issues: result.error.issues.slice(0, 5).map((i) => i.path.join(".") || "body") }, { status: 400 }) };
    }
    return { ok: true, data: result.data };
  }
  return { ok: true, data: parsed as T };
}

/** Lenient reader for routes that treat a missing or malformed body as "no options": always returns a plain object, never null. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers validate each field they read
export async function readObjectBody(req: Request): Promise<any> {
  const parsed = await req.json().catch(() => null);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
}
