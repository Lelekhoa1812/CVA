import { extractListingDetails } from "../../src/lib/auto-apply/discovery";
import assert from "node:assert/strict";
import { extractJsonCandidate, generateJsonSafe } from "../../src/lib/ai";
import { rateLimit, resetRateLimits } from "../../src/lib/rate-limit";
import { boundedJson, readJsonBody } from "../../src/lib/http/json";
import { z } from "zod";
import { runSuite } from "./harness";

runSuite("reliability", [
  {
    name: "extractJsonCandidate handles fences, prose and stray braces",
    run: () => {
      assert.deepEqual(JSON.parse(extractJsonCandidate('{"a":1}')), { a: 1 });
      assert.deepEqual(JSON.parse(extractJsonCandidate('Here you go:\n```json\n{"a":{"b":2}}\n```\nThanks {not json}')), { a: { b: 2 } });
      assert.deepEqual(JSON.parse(extractJsonCandidate('prefix {"a":3} suffix')), { a: 3 });
    },
  },
  {
    name: "generateJsonSafe stops at the total deadline instead of multiplying per-call timeouts",
    run: async () => {
      const realFetch = globalThis.fetch;
      process.env.NVIDIA_NIM_API_KEY_1 = "test-key-not-real";
      process.env.NVIDIA_NIM_JSON_TOTAL_S = "1";
      process.env.NVIDIA_NIM_TIMEOUT_S = "240";
      process.env.NVIDIA_NIM_FIRST_TOKEN_TIMEOUT_S = "120";
      // MOCK: a provider that never answers until the request is aborted.
      globalThis.fetch = ((_url: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        })) as typeof fetch;
      const started = Date.now();
      try {
        await assert.rejects(generateJsonSafe("easy", "x", 2));
      } finally {
        globalThis.fetch = realFetch;
      }
      assert.ok(Date.now() - started < 6000, `took ${Date.now() - started} ms`);
    },
  },
  {
    name: "rateLimit allows the limit then blocks until the window resets",
    run: () => {
      resetRateLimits();
      for (let i = 0; i < 3; i++) assert.equal(rateLimit("k", 3, 1000, 1000).allowed, true);
      const blocked = rateLimit("k", 3, 1000, 1500);
      assert.equal(blocked.allowed, false);
      assert.ok(blocked.retryAfterSeconds >= 1);
      assert.equal(rateLimit("k", 3, 1000, 2100).allowed, true);
      assert.equal(rateLimit("other", 3, 1000, 1500).allowed, true);
    },
  },
  {
    name: "readJsonBody rejects malformed, null, oversized and schema-invalid bodies",
    run: async () => {
      const mk = (body: string, headers: Record<string, string> = {}) => new Request("http://x/", { method: "POST", body, headers });
      const bad = await readJsonBody(mk("{oops"));
      assert.ok(!bad.ok && bad.response.status === 400);
      const nul = await readJsonBody(mk("null"));
      assert.ok(!nul.ok && nul.response.status === 400);
      const big = await readJsonBody(mk("{}", { "content-length": "99999999" }), { maxBytes: 1000 });
      assert.ok(!big.ok && big.response.status === 413);
      const big2 = await readJsonBody(mk(JSON.stringify({ a: "x".repeat(2000) })), { maxBytes: 1000 });
      assert.ok(!big2.ok && big2.response.status === 413);
      const deep = extractListingDetails(`${"<div>".repeat(20_000)}Data Analyst${"</div>".repeat(20_000)}`, "https://jobs.example.com/1");
      assert.ok(deep, "a page nested very deeply is read, not a crash");
      const post = (body: string) => new Request("http://localhost/x", { method: "POST", body });
      assert.deepEqual(await boundedJson(post(""), {}), {});
      assert.equal(await boundedJson(post("{bad"), {}), null);
      assert.equal(await boundedJson(post(JSON.stringify({ a: "x".repeat(200) })), {}, 100), null);
      assert.deepEqual(await boundedJson(post('{"a":1}')), { a: 1 });
      const schema = z.object({ n: z.number() });
      const invalid = await readJsonBody(mk('{"n":"x"}'), { schema });
      assert.ok(!invalid.ok && invalid.response.status === 400);
      const good = await readJsonBody(mk('{"n":4}'), { schema });
      assert.ok(good.ok && good.data.n === 4);
    },
  },
]);
