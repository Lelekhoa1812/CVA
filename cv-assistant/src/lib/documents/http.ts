import { after, NextResponse } from "next/server";
import { modelRateLimit } from "@/lib/rate-limit";
import { advanceAndPassOn } from "./sweep";
import { DocumentError } from "./service";
import { errorCodeFor } from "@/lib/http/error";

/** Turns the refusals this module raises on purpose into JSON. Anything else is handled by withSession. */
export async function answer(task: () => Promise<Response>): Promise<Response> {
  try {
    return await task();
  } catch (error) {
    if (error instanceof DocumentError) return NextResponse.json({ error: error.message, code: errorCodeFor(error.status) }, { status: error.status });
    throw error;
  }
}

/** Messages that start model work. */
export const limitTurns = (userId: string) => modelRateLimit(userId, "documents", 10);

/** Works on the run after the response has gone. Only one caller at a time can hold it, so extra calls do nothing. */
export function continueRun(runId: string) {
  after(() => advanceAndPassOn(runId));
}

/** The raw bytes of an upload, empty when nothing was sent, or null when there is too much. Reading stops at the limit, whatever the headers say. */
export async function readUpload(req: Request, maxBytes: number): Promise<Buffer | null> {
  if (Number(req.headers.get("content-length") || 0) > maxBytes) return null;
  if (!req.body) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length;
    if (size > maxBytes) { await reader.cancel(); return null; }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

/** A private download with a name that works in every browser. */
export function attachment(file: Buffer, filename: string, type: string, view = false): Response {
  const plain = filename.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": type, "Content-Length": String(file.length), "Content-Disposition": `${view ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(filename)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
