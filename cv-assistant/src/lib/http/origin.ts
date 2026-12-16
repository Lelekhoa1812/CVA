// Defence in depth for cookie-authenticated routes: the auth cookie is SameSite=Lax, and on top of that a state-changing request whose
// Origin header names a different site is refused. A request with no Origin header (curl, server-to-server, older clients) is left to the
// normal auth checks, because browsers always send Origin on cross-site POSTs.
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isCrossOriginMutation(method: string, origin: string | null, host: string | null, forwardedHost?: string | null): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return true; // "null" or a malformed Origin on a mutating request
  }
  const allowed = [host, forwardedHost].filter(Boolean).map((value) => String(value).split(",")[0].trim().toLowerCase());
  return !allowed.includes(originHost.toLowerCase());
}
