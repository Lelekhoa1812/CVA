import assert from "node:assert/strict";
import { assertPublicUrl, guardedFetchText, isPrivateAddress, parsePublicHttpUrl, UnsafeUrlError } from "../../src/lib/net/public-url";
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
    name: "safeLinkHref only returns http(s) links",
    run: () => {
      assert.equal(safeLinkHref("javascript:alert(1)"), undefined);
      assert.equal(safeLinkHref("data:text/html,<script>1</script>"), undefined);
      assert.equal(safeLinkHref(undefined), undefined);
      assert.equal(safeLinkHref("https://example.com/a"), "https://example.com/a");
    },
  },
]);
