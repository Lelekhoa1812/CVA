import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isSignedOutPage } from "../../src/lib/signed-out-pages";

// Motivation vs Logic:
// Motivation: the forgot password page bounced a signed-out person back to sign-in, because the app shell loaded their alerts on it and the 401
// was treated as an ended session.
// Logic: one list of signed-out pages, and the shell and the session guard must both use it.
for (const path of ["/login", "/forgot-password", "/reset-password", "/reset-password/", "/base/forgot-password"]) assert.equal(isSignedOutPage(path), true, path);
for (const path of ["/", "/profile", "/settings", "/jobs/login-help", "/forgot-password/extra"]) assert.equal(isSignedOutPage(path), false, path);
for (const file of ["src/components/app/AppShell.tsx", "src/components/AuthFetchGuard.tsx"]) {
  const source = readFileSync(file, "utf8");
  assert.ok(source.includes("isSignedOutPage"), `${file} uses the shared list`);
  assert.ok(!/(startsWith|endsWith)\("\/login"\)/.test(source), `${file} has no sign-in-only check left`);
}
console.log("Signed-out page tests passed");
