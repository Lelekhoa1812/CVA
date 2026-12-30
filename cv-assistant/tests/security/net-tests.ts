import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { assertPublicUrl, guardedFetchText, isPrivateAddress, parsePublicHttpUrl, pinnedFetch, pinnedLookup, privateFetchAllowed, UnsafeUrlError } from "../../src/lib/net/public-url";
import { safeLinkHref } from "../../src/lib/net/safe-link";
import { runSuite } from "./harness";

const publicResolver = async () => ["93.184.216.34"];

runSuite("net guard", [
  {
    name: "literal private, loopback, link-local and metadata hosts are rejected",
    run: () => {
      for (const url of [
        "http://127.0.0.1/", "http://localhost/", "http://10.0.0.5/x", "http://172.16.0.1/", "http://172.31.255.255/", "http://192.168.1.1/",
        "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://[fd00::1]/", "http://[fe80::1]/", "http://[::ffff:127.0.0.1]/",
        "http://0.0.0.0/", "http://100.64.0.1/", "http://metadata.google.internal/", "http://printer.local/", "http://intranet/", "http://2130706433/",
        "http://user:pw@example.com/", "file:///etc/passwd", "javascript:alert(1)", "ftp://example.com/",
      ]) {
        assert.equal(parsePublicHttpUrl(url), null, url);
      }
    },
  },
  {
    name: "ordinary public URLs pass the literal check",
    run: () => {
      for (const url of ["https://boards.greenhouse.io/acme/jobs/1", "http://example.com/a?b=c", "https://8.8.8.8/"]) assert.ok(parsePublicHttpUrl(url), url);
      assert.equal(isPrivateAddress("172.32.0.1"), false);
      assert.equal(isPrivateAddress("172.15.0.1"), false);
      assert.equal(isPrivateAddress("172.20.0.1"), true);
    },
  },
  {
    name: "a public name that resolves to a private address is rejected",
    run: async () => {
      await assert.rejects(assertPublicUrl("https://evil.example.com/", async () => ["10.1.2.3"]), UnsafeUrlError);
      await assert.rejects(assertPublicUrl("https://evil.example.com/", async () => ["93.184.216.34", "127.0.0.1"]), UnsafeUrlError);
      await assert.rejects(assertPublicUrl("https://evil.example.com/", async () => { throw new Error("ENOTFOUND"); }), UnsafeUrlError);
      assert.ok(await assertPublicUrl("https://ok.example.com/", publicResolver));
    },
  },
  {
    name: "a redirect to a private address is blocked and never fetched",
    run: async () => {
      const calls: string[] = [];
      const fetchImpl = (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } });
      }) as typeof fetch;
      await assert.rejects(guardedFetchText("https://jobs.example.com/a", { resolve: publicResolver, fetchImpl }), UnsafeUrlError);
      assert.deepEqual(calls, ["https://jobs.example.com/a"]);
    },
  },
  {
    name: "public redirects are followed and the body is capped",
    run: async () => {
      let n = 0;
      const fetchImpl = (async () => {
        n += 1;
        return n === 1
          ? new Response(null, { status: 301, headers: { location: "/final" } })
          : new Response("x".repeat(5000), { status: 200 });
      }) as typeof fetch;
      const result = await guardedFetchText("https://jobs.example.com/a", { resolve: publicResolver, fetchImpl, maxBytes: 1000 });
      assert.equal(result.url, "https://jobs.example.com/final");
      assert.equal(result.body.length, 1000);
    },
  },
  {
    name: "redirect loops stop after the hop limit",
    run: async () => {
      const fetchImpl = (async () => new Response(null, { status: 302, headers: { location: "https://jobs.example.com/again" } })) as typeof fetch;
      await assert.rejects(guardedFetchText("https://jobs.example.com/a", { resolve: publicResolver, fetchImpl, maxRedirects: 3 }), UnsafeUrlError);
    },
  },
  {
    name: "every redirect hop is fetched with a lookup that re-checks the address it connects to",
    run: async () => {
      const lookups: unknown[] = [];
      let n = 0;
      const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit & { lookup?: unknown }) => {
        lookups.push(init?.lookup);
        n += 1;
        return n === 1
          ? new Response(null, { status: 302, headers: { location: "https://cdn.example.com/b" } })
          : new Response("ok", { status: 200 });
      }) as typeof fetch;
      await guardedFetchText("https://jobs.example.com/a", { resolve: publicResolver, fetchImpl });
      assert.equal(lookups.length, 2);
      for (const lookup of lookups) assert.equal(typeof lookup, "function");
    },
  },
  {
    name: "the pinned lookup refuses a name whose connect-time answer is private (DNS rebinding)",
    run: async () => {
      const answers = [["93.184.216.34"], ["127.0.0.1"]];
      const lookup = pinnedLookup(async () => answers.shift() ?? ["127.0.0.1"]);
      const first = await new Promise<unknown>((resolve) => lookup("rebind.example.com", { all: false }, (error, address) => resolve(error ?? address)));
      assert.equal(first, "93.184.216.34");
      const second = await new Promise<unknown>((resolve) => lookup("rebind.example.com", { all: false }, (error) => resolve(error)));
      assert.ok(second instanceof UnsafeUrlError);
      const mixed = await new Promise<unknown>((resolve) => pinnedLookup(async () => ["10.0.0.1", "93.184.216.34"])("x.example.com", { all: true }, (error) => resolve(error)));
      assert.ok(mixed instanceof UnsafeUrlError);
    },
  },
  {
    name: "the pinned transport reads a local server through an injected lookup, and refuses a loopback name by default",
    run: async () => {
      const server = createServer((req, res) => {
        if (req.url === "/redirect") { res.writeHead(302, { location: "/final" }); res.end(); return; }
        res.writeHead(200, { "content-type": "text/plain", "x-two": "a", "x-two-b": "b" });
        res.end("hello");
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
      try {
        const port = (server.address() as AddressInfo).port;
        // Stand-in for a public name that answers 127.0.0.1: the transport must connect to whatever the lookup returns.
        const loopback = (_host: string, options: unknown, cb: (error: Error | null, ...rest: unknown[]) => void) => {
          if (typeof options === "object" && options !== null && (options as { all?: boolean }).all) cb(null, [{ address: "127.0.0.1", family: 4 }]);
          else cb(null, "127.0.0.1", 4);
        };
        const response = await pinnedFetch(`http://pinned.example.test:${port}/a`, { lookup: loopback as never });
        assert.equal(response.status, 200);
        assert.equal(await response.text(), "hello");
        const redirect = await pinnedFetch(`http://pinned.example.test:${port}/redirect`, { lookup: loopback as never });
        assert.equal(redirect.status, 302);
        assert.equal(redirect.headers.get("location"), "/final");
        await assert.rejects(pinnedFetch(`http://localhost:${port}/a`), UnsafeUrlError);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  },
  {
    name: "a name that answers public for the check and private for the connection is never connected to",
    run: async () => {
      let n = 0;
      const resolve = async () => { n += 1; return n === 1 ? ["93.184.216.34"] : ["127.0.0.1"]; };
      await assert.rejects(guardedFetchText("http://rebind.example.test:9/a", { resolve }), UnsafeUrlError);
      assert.equal(n, 2);
    },
  },
  {
    name: "CVA_ALLOW_PRIVATE_FETCH only applies outside production and outside Vercel",
    run: () => {
      const env = (values: Record<string, string>) => ({ CVA_ALLOW_PRIVATE_FETCH: "1", ...values }) as unknown as NodeJS.ProcessEnv;
      assert.equal(privateFetchAllowed(env({ NODE_ENV: "production" })), false);
      assert.equal(privateFetchAllowed(env({ NODE_ENV: "production", VERCEL: "1" })), false);
      assert.equal(privateFetchAllowed(env({ NODE_ENV: "development", VERCEL_ENV: "preview" })), false);
      assert.equal(privateFetchAllowed(env({ NODE_ENV: "development", VERCEL: "1" })), false);
      assert.equal(privateFetchAllowed(env({ NODE_ENV: "test" })), true);
      assert.equal(privateFetchAllowed(env({ NODE_ENV: "test", CVA_ALLOW_PRIVATE_FETCH: "0" })), false);
    },
  },
  {
    name: "safeLinkHref only returns http(s) links",
    run: () => {
      assert.equal(safeLinkHref("javascript:alert(1)"), undefined);
      assert.equal(safeLinkHref("data:text/html,<script>1</script>"), undefined);
      assert.equal(safeLinkHref(undefined), undefined);
      assert.equal(safeLinkHref("https://example.com/a"), "https://example.com/a");
    },
  },
  {
    name: "a compressed page is read as text, whichever way the server packed it",
    run: async () => {
      const page = "<p>This job has expired</p>";
      const packed = { gzip: gzipSync, br: brotliCompressSync, deflate: deflateSync } as const;
      let asked = "";
      const server = createServer((request, response) => {
        asked = String(request.headers["accept-encoding"] || "");
        const encoding = request.url!.slice(1) as keyof typeof packed;
        response.writeHead(200, { "content-encoding": encoding });
        response.end(packed[encoding](page));
      });
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      const lookup = ((_host: string, options: { all?: boolean }, callback: (error: null, address: unknown, family?: number) => void) =>
        options?.all ? callback(null, [{ address: "127.0.0.1", family: 4 }]) : callback(null, "127.0.0.1", 4)) as never;
      try {
        for (const encoding of Object.keys(packed)) {
          const response = await pinnedFetch(`http://pages.example.com:${(server.address() as AddressInfo).port}/${encoding}`, { lookup });
          assert.equal(await response.text(), page, encoding);
          assert.match(asked, /gzip/);
        }
      } finally {
        server.close();
      }
    },
  },
]);
