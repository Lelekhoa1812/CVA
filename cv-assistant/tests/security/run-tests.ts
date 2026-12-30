// Runs every security suite in sequence. Each suite exits non-zero on failure.
import { spawnSync } from "node:child_process";

const suites = ["net-tests.ts", "browser-guard-tests.ts", "reliability-tests.ts", "route-auth-tests.ts", "auth-input-tests.ts", "input-tests.ts", "pdf-tests.ts", "approval-tests.ts", "report-tests.ts", "error-format-tests.ts", "upload-parts-tests.ts", "rate-limit-shared-tests.ts", "username-case-tests.ts", "session-revocation-tests.ts", "password-reset-tests.ts", "login-lockout-tests.ts", "browser-storage-tests.ts", "signed-out-pages-tests.ts"];
for (const suite of suites) {
  const result = spawnSync(process.execPath, ["-r", "tsconfig-paths/register", "-r", "sucrase/register/ts", `tests/security/${suite}`], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
