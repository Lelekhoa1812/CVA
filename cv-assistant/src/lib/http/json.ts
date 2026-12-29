import { NextResponse, type NextRequest } from "next/server";
import type { ZodType } from "zod";
import { errorCodeFor } from "@/lib/http/error";

// Motivation vs Logic:
// Motivation: many routes called `await req.json()` bare, so malformed or oversized bodies and a literal `null` became unhandled 500s.
// Logic: one reader that enforces a byte cap, returns 400/413 for bad input, and optionally validates with a zod schema.

export type JsonResult<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- routes validate each field they read
export type JsonObject = any;

export const DEFAULT_JSON_LIMIT_BYTES = 1_000_000;

/** Reads raw bytes up to the cap. Content-Length is only a first reject: a missing or short header still stops at the real size. */
export async function readBoundedBytes(req: Request, maxBytes: number): Promise<Buffer | null> {
  if (Number(req.headers.get("content-length") || 0) > maxBytes) return null;
  if (!req.body) return Buffer.alloc(0);
  if (req.bodyUsed) throw new TypeError("The request body has already been read.");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > maxBytes) {
        // A slow or failed cancellation must not delay returning the size error.
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(part.value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

/** Reads raw bytes up to the cap. A split UTF-8 character is decoded only once the body is complete. */
async function readBoundedText(req: Request, maxBytes: number): Promise<string | null> {
  const bytes = await readBoundedBytes(req, maxBytes);
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

export async function readJsonBody<T = unknown>(
  req: NextRequest | Request,
  options: { maxBytes?: number; schema?: ZodType<T> } = {},
): Promise<JsonResult<T>> {
  const maxBytes = options.maxBytes ?? DEFAULT_JSON_LIMIT_BYTES;
  let text: string | null;
  try {
    text = await readBoundedText(req, maxBytes);
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Could not read the request body.", code: errorCodeFor(400) }, { status: 400 }) };
  }
  if (text === null) {
    return { ok: false, response: NextResponse.json({ error: "Request body is too large.", code: errorCodeFor(413) }, { status: 413 }) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Request body must be valid JSON.", code: errorCodeFor(400) }, { status: 400 }) };
  }
  if (parsed === null || typeof parsed !== "object") {
    return { ok: false, response: NextResponse.json({ error: "Request body must be a JSON object.", code: errorCodeFor(400) }, { status: 400 }) };
  }
  if (options.schema) {
    const result = options.schema.safeParse(parsed);
    if (!result.success) {
      return { ok: false, response: NextResponse.json({ error: "Invalid request.", code: errorCodeFor(400), issues: result.error.issues.slice(0, 5).map((i) => i.path.join(".") || "body") }, { status: 400 }) };
    }
    return { ok: true, data: result.data };
  }
  return { ok: true, data: parsed as T };
}

/** The parsed body for a route that checks it with its own schema: `empty` for no body, null when it is malformed or over the cap. */
export async function boundedJson(req: Request, empty: unknown = null, maxBytes = DEFAULT_JSON_LIMIT_BYTES): Promise<JsonObject> {
  try {
    const text = await readBoundedText(req, maxBytes);
    if (text === null) return null;
    if (!text.trim()) return empty;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Lenient reader for routes that treat a missing or malformed body as "no options": always returns a plain object, never null. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers validate each field they read
export async function readObjectBody(req: Request): Promise<any> {
  const parsed = await boundedJson(req);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
}
