import { errorCodeFor } from "@/lib/http/error";
// Motivation vs Logic:
// Motivation: login, registration and the model-backed routes had no throttle, so one client could guess passwords or burn the shared NVIDIA quota.
// Logic: a fixed-window counter per key. State lives in this server instance only, so on serverless the effective limit is per warm instance;
// it blunts bursts and brute force but is not a global quota. A shared store would be needed for a hard guarantee.

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();
const MAX_KEYS = 5000;

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSeconds: number };

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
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

export function resetRateLimits() {
  windows.clear();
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
export function modelRateLimit(userId: string, bucket: string, limit = 60, windowMs = 60_000): Response | null {
  return tooManyRequests(rateLimit(`model:${bucket}:${userId}`, limit, windowMs));
}
