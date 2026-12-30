// Route inventory test: every API route handler must refuse a request that carries no session cookie,
// and a request with a tampered or foreign-signed token. Public routes are listed explicitly.
// No database is configured here, so a handler that touches MongoDB before checking auth would fail with a 500.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import jwt from "jsonwebtoken";
import { NextRequest } from "next/server";
import { runSuite, type TestCase } from "./harness";

process.env.JWT_SECRET = "route-test-secret-not-real";
delete process.env.MONGO_URI;

const API_ROOT = path.join(process.cwd(), "src/app/api");
const PUBLIC_ROUTES = new Set(["auth/login", "auth/register", "auth/logout", "auth/forgot", "auth/reset", "[...path]"]); // [...path] only says "Not found."
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function findRoutes(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return findRoutes(full);
    return entry.name === "route.ts" ? [full] : [];
  });
}

function request(method: string, token?: string) {
  const hasBody = method !== "GET" && method !== "DELETE";
  return new NextRequest("http://localhost/api/test-route", {
    method,
    headers: { "content-type": "application/json", ...(token ? { cookie: `auth_token=${token}` } : {}) },
    body: hasBody ? "{}" : undefined,
  });
}

const routes = findRoutes(API_ROOT).sort();
const tests: TestCase[] = [
  {
    name: `inventory finds the API routes (${routes.length})`,
    run: () => assert.ok(routes.length >= 45, `only ${routes.length} routes found`),
  },
];

const forged = jwt.sign({ userId: "507f1f77bcf86cd799439011", username: "mallory" }, "a-different-secret");
const noneAlg = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from('{"userId":"507f1f77bcf86cd799439011","username":"x"}').toString("base64url")}.`;

for (const file of routes) {
  const rel = path.relative(API_ROOT, path.dirname(file)).split(path.sep).join("/");
  if (PUBLIC_ROUTES.has(rel)) continue;
  tests.push({
    name: `/api/${rel} rejects missing, forged and alg=none tokens with 401`,
    run: async () => {
      const mod = await import(file);
      const handlers = METHODS.filter((m) => typeof mod[m] === "function");
      assert.ok(handlers.length > 0, "route exports no HTTP handler");
      let guarded = 0;
      for (const method of handlers) {
        for (const [label, token] of [["no cookie", undefined], ["forged", forged], ["alg none", noneAlg]] as const) {
          const response: Response = await mod[method](request(method, token), { params: Promise.resolve({ jobId: "507f1f77bcf86cd799439011", id: "507f1f77bcf86cd799439011", leadId: "507f1f77bcf86cd799439011" }) });
          // A method the route does not take is refused outright, before anything is read.
          if (response.status === 405 && (await response.clone().json()).code === "method_not_allowed") continue;
          guarded += 1;
          assert.equal(response.status, 401, `${method} (${label}) returned ${response.status}`);
        }
      }
      assert.ok(guarded > 0, "every method is refused, so no guard was tested");
    },
  });
}

runSuite("route auth", tests);
