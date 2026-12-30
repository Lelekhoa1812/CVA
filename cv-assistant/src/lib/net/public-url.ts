import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { pipeline, Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

// Motivation vs Logic:
// Motivation: job links come from scraped third-party pages. A hostile posting could point the server at an internal address,
// a cloud metadata endpoint or a file:// URL and have the response stored and shown back.
// Logic: one guard for every server-side fetch. Only http(s) on public hosts, checked by literal and by DNS answer, on every redirect hop, with a body cap.

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan", ".intranet", ".corp"];
const BLOCKED_NAMES = new Set(["localhost", "metadata", "metadata.google.internal", "instance-data"]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

const V4_BLOCKS: Array<[string, number]> = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

export function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  if (value === null) return true;
  return V4_BLOCKS.some(([base, bits]) => {
    const start = ipv4ToInt(base)!;
    const size = 2 ** (32 - bits);
    return value >= start && value < start + size;
  });
}

export function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (lower === "::" || lower === "::1") return true;
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/) || lower.match(/^::(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  const hexMapped = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return isPrivateIpv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const first = parseInt(lower.split(":")[0] || "0", 16);
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (lower.startsWith("64:ff9b:")) return true; // NAT64 can reach private IPv4
  if (lower.startsWith("2001:db8:")) return true; // documentation
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip.replace(/^\[|\]$/g, ""));
  if (kind === 4) return isPrivateIpv4(ip);
  if (kind === 6) return isPrivateIpv6(ip);
  return true;
}

/** Literal check only: scheme, credentials, port, blocked names and private IP literals. */
export function parsePublicHttpUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return null;
  if (BLOCKED_NAMES.has(host) || BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null;
  if (isIP(host.replace(/^\[|\]$/g, ""))) return isPrivateAddress(host) ? null : url;
  if (!host.includes(".")) return null;
  return url;
}

export function isPublicHttpUrl(raw: unknown): boolean {
  return parsePublicHttpUrl(raw) !== null;
}

export class UnsafeUrlError extends Error {
  constructor(message = "URL is not a public http(s) address.") {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export type Resolver = (host: string) => Promise<string[]>;

const defaultResolver: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address);

/** Literal check plus DNS: every address the name resolves to must be public. */
export async function assertPublicUrl(raw: string, resolve: Resolver = defaultResolver): Promise<URL> {
  const url = parsePublicHttpUrl(raw);
  if (!url) throw new UnsafeUrlError();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return url;
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new UnsafeUrlError("Host could not be resolved.");
  }
  if (!addresses.length || addresses.some(isPrivateAddress)) throw new UnsafeUrlError("Host resolves to a non-public address.");
  return url;
}

/**
 * The DNS lookup the socket uses. It asks the resolver again at connect time and refuses any private answer, so the address that
 * was checked is the address that is connected to. A name that answers public once and private the next time (DNS rebinding) fails here.
 */
export type PinnedLookup = (
  hostname: string,
  options: { all?: boolean } | number | undefined,
  callback: (error: Error | null, address?: unknown, family?: number) => void,
) => void;

export function pinnedLookup(resolve: Resolver = defaultResolver): PinnedLookup {
  return (hostname, options, callback) => {
    const wantAll = typeof options === "object" && options !== null && options.all === true;
    void (async () => {
      let addresses: string[];
      try {
        addresses = await resolve(hostname);
      } catch {
        callback(new UnsafeUrlError("Host could not be resolved."));
        return;
      }
      if (!addresses.length || addresses.some(isPrivateAddress)) {
        callback(new UnsafeUrlError("Host resolves to a non-public address."));
        return;
      }
      if (wantAll) callback(null, addresses.map((address) => ({ address, family: isIP(address) })));
      else callback(null, addresses[0], isIP(addresses[0]));
    })();
  };
}

export type PinnedFetchInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  lookup?: PinnedLookup;
};

/**
 * A fetch-like request over node:http(s) whose socket lookup is pinned (see pinnedLookup). Redirects are not followed here:
 * guardedFetchText follows them and pins every hop again.
 */
export function pinnedFetch(rawUrl: string, init: PinnedFetchInit = {}): Promise<Response> {
  const url = new URL(rawUrl);
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  // node:http neither asks for compression nor unpacks it, and some hosts compress anyway.
  const headers: Record<string, string> = { "accept-encoding": "gzip, deflate, br", ...(init.headers || {}) };
  if (init.body !== undefined) headers["content-length"] = String(Buffer.byteLength(init.body));
  return new Promise<Response>((resolve, reject) => {
    if (init.signal?.aborted) {
      reject(init.signal.reason ?? new UnsafeUrlError("Request aborted."));
      return;
    }
    const request = send(url, {
      method: init.method ?? "GET",
      headers,
      // A caller with no signal must not wait for ever on a server that never answers.
      signal: init.signal ?? AbortSignal.timeout(300_000),
      lookup: (init.lookup ?? pinnedLookup()) as never,
    }, (incoming) => {
      const status = incoming.statusCode ?? 0;
      if (status < 200 || status > 599) {
        incoming.resume();
        reject(new UnsafeUrlError(`Unexpected response status ${status}.`));
        return;
      }
      const responseHeaders = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value === undefined) continue;
        for (const item of Array.isArray(value) ? value : [value]) responseHeaders.append(name, item);
      }
      const nullBody = status === 204 || status === 205 || status === 304;
      if (nullBody) incoming.resume();
      const encoding = String(incoming.headers["content-encoding"] || "").trim().toLowerCase();
      const unpack = encoding === "gzip" || encoding === "x-gzip" ? createGunzip() : encoding === "deflate" ? createInflate() : encoding === "br" ? createBrotliDecompress() : null;
      // pipeline passes a broken or cut-off stream on as an error. The caller's size limit counts the unpacked bytes.
      const body = unpack && !nullBody ? pipeline(incoming, unpack, () => undefined) : incoming;
      resolve(new Response(nullBody ? null : (Readable.toWeb(body) as unknown as ReadableStream<Uint8Array>), { status, headers: responseHeaders }));
    });
    request.on("error", reject);
    if (init.body !== undefined) request.write(init.body);
    request.end();
  });
}

export type GuardedFetchOptions = {
  method?: string;
  body?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  maxBytes?: number;
  maxRedirects?: number;
  resolve?: Resolver;
  /** Tests only: replaces the pinned transport. It receives the pinned lookup in init.lookup. */
  fetchImpl?: (input: string, init: RequestInit & { lookup: PinnedLookup }) => Promise<Response>;
};

/**
 * CVA_ALLOW_PRIVATE_FETCH=1 lets the auto-apply fetch helper talk to a local test server. It is ignored on a production build and on any
 * Vercel deployment, so a deployed server cannot be pointed at private addresses by an environment variable. The browser suites run a
 * production build and need no private fetch, so they are unaffected.
 */
export function privateFetchAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CVA_ALLOW_PRIVATE_FETCH !== "1") return false;
  if (env.NODE_ENV === "production") return false;
  if (env.VERCEL || env.VERCEL_ENV) return false;
  return true;
}

const DEFAULT_MAX_BYTES = 2_000_000;

async function readCapped(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        text += decoder.decode(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return text;
}

/**
 * Fetches a public page. Follows redirects by hand so each hop is validated, and truncates the body at maxBytes.
 * Throws UnsafeUrlError for a blocked address; network errors propagate.
 */
export async function guardedFetchText(
  rawUrl: string,
  options: GuardedFetchOptions = {},
): Promise<{ status: number; ok: boolean; url: string; body: string; headers: Headers }> {
  const maxRedirects = options.maxRedirects ?? 5;
  let current = rawUrl;
  let method = options.method ?? "GET";
  let body = options.body;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await assertPublicUrl(current, options.resolve);
    // Every hop gets its own pinned lookup, so the connection is checked against the same resolver at connect time.
    const lookup = pinnedLookup(options.resolve);
    const init = { method, body, headers: options.headers, signal: options.signal, cache: "no-store" as const, redirect: "manual" as const, lookup };
    const response = options.fetchImpl ? await options.fetchImpl(url.toString(), init) : await pinnedFetch(url.toString(), init);
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => undefined);
      current = new URL(location, url).toString();
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
        method = "GET";
        body = undefined;
      }
      continue;
    }
    const text = await readCapped(response, options.maxBytes ?? DEFAULT_MAX_BYTES);
    return { status: response.status, ok: response.ok, url: url.toString(), body: text, headers: response.headers };
  }
  throw new UnsafeUrlError("Too many redirects.");
}
