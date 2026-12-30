import { createHash } from "node:crypto";
import { errorCodeFor } from "@/lib/http/error";
import { connectToDatabase, hasDatabaseTarget } from "@/lib/db";
import { RateLimitModel } from "@/lib/models/RateLimit";
// Motivation vs Logic:
// Motivation: login, registration and the model-backed routes had no throttle, so one client could guess passwords or burn the shared NVIDIA quota.
// Logic: a fixed-window counter per key, shared by every instance through MongoDB (one atomic update per hit). On serverless each warm instance
// used to keep its own count, so the effective limit was per instance. If there is no database, or it fails or takes longer than DB_TIMEOUT_MS,
// the request is counted in this instance's memory instead: it is still answered and still limited, just not shared.

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();
const MAX_KEYS = 5000;
const DB_TIMEOUT_MS = 2000;

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSeconds: number };

/** The in-memory window only. Exported for the fallback path and for tests that inject a clock. */
export function rateLimitInMemory(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
  if (windows.size > MAX_KEYS) {
    for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
    if (windows.size > MAX_KEYS) windows.clear();
  }
  const current = windows.get(key);
  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }
  current.count += 1;
  const allowed = current.count <= limit;
  return { allowed, remaining: Math.max(0, limit - current.count), retryAfterSeconds: allowed ? 0 : Math.ceil((current.resetAt - now) / 1000) };
}

/** Reads the count for `key` without adding to it. `allowed` means one more hit would still be within the limit. */
export function peekRateLimitInMemory(key: string, limit: number, now = Date.now()): RateLimitResult {
  const current = windows.get(key);
  const count = !current || current.resetAt <= now ? 0 : current.count;
  return resultFor(count, limit, current && current.resetAt > now ? current.resetAt : now, now);
}

function resultFor(count: number, limit: number, resetAt: number, now: number): RateLimitResult {
  const allowed = count < limit;
  return { allowed, remaining: Math.max(0, limit - count), retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000)) };
}

/** Clears only this instance's memory. A shared count in MongoDB is left alone, so a test can simulate a second instance. */
export function clearRateLimitMemory() {
  windows.clear();
}

const digest = (key: string) => createHash("sha256").update(key).digest("hex");

// One atomic update. A stored window that has ended is restarted; otherwise the count goes up by one. The pipeline form lets the
// server decide from its stored values, so two instances never both see the same count.
async function countInDatabase(key: string, limit: number, windowMs: number, now: number): Promise<RateLimitResult> {
  await connectToDatabase();
  const started = new Date(now);
  const expiresAt = new Date(now + windowMs);
  const stillOpen = { $gt: [{ $ifNull: ["$expiresAt", new Date(0)] }, started] };
  const update = [
    {
      $set: {
        count: { $cond: [stillOpen, { $add: [{ $ifNull: ["$count", 0] }, 1] }, 1] },
        expiresAt: { $cond: [stillOpen, "$expiresAt", expiresAt] },
      },
    },
  ];
  const run = () =>
    RateLimitModel.findOneAndUpdate({ _id: digest(key) }, update, { upsert: true, updatePipeline: true, lean: true, returnDocument: "after" });
  let doc;
  try {
    doc = await run();
  } catch (error) {
    // Two first hits on a new key can both insert; the loser gets a duplicate-key error and the second attempt updates the winner's document.
    if ((error as { code?: number }).code !== 11000) throw error;
    doc = await run();
  }
  if (!doc) throw new Error("rate limit update returned no document");
  const resetAt = new Date(doc.expiresAt).getTime();
  const count = doc.count;
  const allowed = count <= limit;
  return { allowed, remaining: Math.max(0, limit - count), retryAfterSeconds: allowed ? 0 : Math.ceil((resetAt - now) / 1000) };
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("rate limit store timed out")), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Counts one hit for `key` in the shared store, or in this instance's memory when the store is unavailable. Never throws. */
export async function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitResult> {
  if (hasDatabaseTarget()) {
    try {
      return await withTimeout(countInDatabase(key, limit, windowMs, now), DB_TIMEOUT_MS);
    } catch (error) {
      // Only the error's name is logged: messages can carry connection details, and the key holds usernames and IP addresses.
      console.warn("rate limit store unavailable; counting in this instance", error instanceof Error ? error.name : "error");
    }
  }
  return rateLimitInMemory(key, limit, windowMs, now);
}

// Reads the stored count without changing it. A window that has ended counts as empty, as it does when counting.
async function peekInDatabase(key: string, limit: number, now: number): Promise<RateLimitResult> {
  await connectToDatabase();
  const doc = await RateLimitModel.findById(digest(key)).lean();
  if (!doc || new Date(doc.expiresAt).getTime() <= now) return resultFor(0, limit, now, now);
  return resultFor(doc.count, limit, new Date(doc.expiresAt).getTime(), now);
}

/**
 * Says whether `key` is already at its limit, without counting a hit. Use it to refuse early and count only the failures with rateLimit().
 * Falls back to this instance's memory when the store is unavailable, as rateLimit() does. Never throws.
 */
export async function peekRateLimit(key: string, limit: number, now = Date.now()): Promise<RateLimitResult> {
  if (hasDatabaseTarget()) {
    try {
      return await withTimeout(peekInDatabase(key, limit, now), DB_TIMEOUT_MS);
    } catch (error) {
      console.warn("rate limit store unavailable; reading this instance's count", error instanceof Error ? error.name : "error");
    }
  }
  return peekRateLimitInMemory(key, limit, now);
}

/** Clears this instance's memory and, when there is a database, the shared counters. */
export async function resetRateLimits() {
  clearRateLimitMemory();
  if (!hasDatabaseTarget()) return;
  await connectToDatabase();
  await RateLimitModel.deleteMany({});
}

export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Returns a 429 response when the caller is over the limit, otherwise null. */
export function tooManyRequests(result: RateLimitResult): Response | null {
  if (result.allowed) return null;
  return new Response(JSON.stringify({ error: "Too many requests. Please wait and try again.", code: errorCodeFor(429) }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": String(Math.max(1, result.retryAfterSeconds)) },
  });
}

/** Per-user throttle for routes that spend model quota. Returns a 429 response when over the limit, otherwise null. */
export async function modelRateLimit(userId: string, bucket: string, limit = 60, windowMs = 60_000): Promise<Response | null> {
  return tooManyRequests(await rateLimit(`model:${bucket}:${userId}`, limit, windowMs));
}
