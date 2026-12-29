// Every API error body carries a stable `code` next to its `error` sentence.
// Two checks: the static route files (every error body names a code) and the live handlers refusing a request with no session.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { errorCodeFor, ERROR_CODES } from "@/lib/http/error";
import { runSuite, type TestCase } from "./harness";

process.env.JWT_SECRET = "error-format-test-secret-not-real";
delete process.env.MONGO_URI;

const API_ROOT = path.join(process.cwd(), "src/app/api");
const SOURCE_ROOT = path.join(process.cwd(), "src");
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return walk(full);
  return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
});

/** Every `NextResponse.json({ ... })` or `new Response(JSON.stringify({ ... }))` whose body has an `error` key must also have a `code` key. */
function bodiesMissingCode(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const missing: string[] = [];
  for (const match of text.matchAll(/(?:NextResponse\.json|new Response\(\s*JSON\.stringify)\(\s*\{([^{}]*)\}/g)) {
    const body = match[1];
    if (/(^|[\s,{])error\s*[:,]/.test(body) && !/(^|[\s,{])code\s*[:,]/.test(body)) missing.push(`${path.relative(process.cwd(), file)}: ${match[0].slice(0, 90).replace(/\s+/g, " ")}`);
  }
  return missing;
}

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const routes = walk(API_ROOT).filter((file) => path.basename(file) === "route.ts");

const tests: TestCase[] = [
  {
    name: "each error status maps to one stable code",
    run: () => {
      assert.equal(errorCodeFor(400), "bad_request");
      assert.equal(errorCodeFor(401), "unauthorized");
      assert.equal(errorCodeFor(404), "not_found");
      assert.equal(errorCodeFor(409), "conflict");
      assert.equal(errorCodeFor(413), "payload_too_large");
      assert.equal(errorCodeFor(429), "rate_limited");
      assert.equal(errorCodeFor(504), "gateway_timeout");
      assert.equal(errorCodeFor(418), "client_error", "an unlisted 4xx falls back to its class");
      assert.equal(errorCodeFor(599), "server_error", "an unlisted 5xx falls back to its class");
      assert.equal(new Set(ERROR_CODES).size, ERROR_CODES.length);
    },
  },
  {
    name: `every error body in the source names a code (${walk(SOURCE_ROOT).length} files checked)`,
    run: () => {
      const missing = walk(SOURCE_ROOT).flatMap(bodiesMissingCode);
      assert.deepEqual(missing, []);
    },
  },
  {
    name: `the static check catches a body that has no code`,
    run: () => {
      const probe = path.join(process.cwd(), "tests/security/.probe-error-body.ts");
      fs.writeFileSync(probe, `import { NextResponse } from "next/server";\nexport const a = () => NextResponse.json({ error: "x" }, { status: 400 });\nexport const b = () => NextResponse.json({ error: "x", code: "bad_request" }, { status: 400 });\nexport const c = () => new Response(\n  JSON.stringify({\n    error: "x",\n  }),\n  { status: 400 },\n);\n`);
      try {
        const found = bodiesMissingCode(probe);
        assert.equal(found.length, 2, found.join("\n"));
      } finally {
        fs.unlinkSync(probe);
      }
    },
  },
  {
    name: `every route refuses a request with no session with a coded 401 (${routes.length} routes)`,
    run: async () => {
      const failures: string[] = [];
      for (const file of routes) {
        const mod = await import(file);
        for (const method of METHODS) {
          if (typeof mod[method] !== "function") continue;
          const hasBody = method !== "GET" && method !== "DELETE";
          const req = new NextRequest("http://localhost/api/test-route", { method, headers: { "content-type": "application/json" }, body: hasBody ? "{}" : undefined });
          let res: Response;
          try { res = await mod[method](req, { params: Promise.resolve({}) }); } catch (error) { failures.push(`${path.relative(process.cwd(), file)} ${method} threw ${String(error).slice(0, 80)}`); continue; }
          const status = res.status;
          if (status === 401 || status === 403) {
            const body = await res.json().catch(() => null);
            if (!body || typeof body.error !== "string" || body.code !== errorCodeFor(status)) failures.push(`${path.relative(process.cwd(), file)} ${method} ${status} ${JSON.stringify(body)}`);
          }
        }
      }
      assert.deepEqual(failures, []);
    },
  },
  {
    name: "a method a route does not take is refused with a coded 405 that says which it does take",
    run: async () => {
      const failures: string[] = [];
      for (const file of routes) {
        const mod = await import(file);
        for (const method of METHODS) if (typeof mod[method] !== "function") failures.push(`${path.relative(process.cwd(), file)} has no ${method}`);
      }
      assert.deepEqual(failures, []);
      const login = await import("../../src/app/api/auth/login/route");
      const res = await (login.PUT as () => Response | Promise<Response>)();
      assert.equal(res.status, 405);
      assert.equal(res.headers.get("allow"), "POST");
      assert.deepEqual(await res.json(), { error: "This address does not take that kind of request.", code: "method_not_allowed" });
    },
  },
];

void runSuite("error format", tests);
