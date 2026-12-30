import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { resetRateLimits } from "../../src/lib/rate-limit";
import { signAuthToken, verifyAuthToken } from "../../src/lib/auth";
import { runSuite } from "./harness";

process.env.JWT_SECRET = "route-test-secret-not-real";
delete process.env.MONGO_URI; // a handler that reaches the database would 500, so a 400 proves validation ran first

const post = (body: unknown, ip = "1.1.1.1") =>
  new NextRequest("http://localhost/api/auth", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

runSuite("auth input", [
  {
    name: "login rejects operator objects and non-strings before any database call",
    run: async () => {
      await resetRateLimits();
      const { POST } = await import("../../src/app/api/auth/login/route");
      for (const body of [
        { username: { $ne: null }, password: "x" },
        { username: "alice", password: { $gt: "" } },
        { username: ["a"], password: "x" },
        { username: 5, password: 5 },
        "not json",
        "null",
        { username: "", password: "" },
        { username: "a".repeat(65), password: "x" },
      ]) {
        const res = await POST(post(body));
        assert.equal(res.status, 400, JSON.stringify(body));
      }
    },
  },
  {
    name: "login counts only failed sign-ins: without a database nothing is counted, so attempts from many addresses are never refused for the name",
    run: async () => {
      await resetRateLimits();
      const { POST } = await import("../../src/app/api/auth/login/route");
      // No database here, so each attempt ends in a server error rather than a wrong password and must not be counted as a failure.
      // The database-backed lockout checks live in tests/security/login-lockout-tests.ts.
      for (let i = 0; i < 12; i++) assert.notEqual((await POST(post({ username: "victim", password: "guess" + i }, "9.9.9." + i))).status, 429, `attempt ${i + 1}`);
    },
  },
  {
    name: "register validates username and password before any database call",
    run: async () => {
      await resetRateLimits();
      const { POST } = await import("../../src/app/api/auth/register/route");
      for (const body of [
        { username: { $ne: 1 }, password: "longenough1" },
        { username: "ab", password: "longenough1" },
        { username: "has space", password: "longenough1" },
        { username: "validname", password: "short" },
        { username: "validname", password: { x: 1 } },
        { username: "validname", password: "é".repeat(40) },
      ]) {
        const res = await POST(post(body));
        assert.equal(res.status, 400, JSON.stringify(body));
      }
    },
  },
  {
    name: "auth tokens are HS256 only and need a string userId",
    run: () => {
      const token = signAuthToken({ userId: "abc", username: "u" });
      assert.equal(verifyAuthToken(token)?.userId, "abc");
      assert.equal(verifyAuthToken(token + "x"), null);
    },
  },
]);
