// Runs the browser suites. Each file gets a fresh production server and cleared rate limit counters, because
// registration is limited to 10 an hour per client and the count is shared through the database.
// Needs: `npm run build` first, MONGO_URI and JWT_SECRET in the environment, and Playwright's Chromium.
// The tests register fixed usernames, so they need an empty database: CI's Mongo service is fresh each run.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.CVA_BROWSER_PORT || 3111);
const base = `http://127.0.0.1:${port}`;
const suites = [
  "tests/jobs/history-browser.mjs",
  "tests/jobs/history-refresh-browser.mjs",
  "tests/jobs/stage-race-browser.mjs",
  "tests/search/search-stale-browser.mjs",
  "tests/search/search-eof-browser.mjs",
];

for (const name of ["MONGO_URI", "JWT_SECRET"]) {
  if (!process.env[name]) throw new Error(`${name} must be set`);
}
// The suites register users and the counters are cleared, so only a database on this machine will do.
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.MONGO_URI)) throw new Error("MONGO_URI must point to a disposable MongoDB on this machine");
if (!existsSync(join(root, ".next", "BUILD_ID"))) throw new Error("No production build found. Run npm run build first.");

async function clearRateLimits() {
  // The app always uses this database name (src/lib/db.ts).
  const connection = await mongoose.createConnection(process.env.MONGO_URI, { dbName: "cv_assistant" }).asPromise();
  try {
    await connection.collection("ratelimits").deleteMany({});
  } finally {
    await connection.close();
  }
}

async function portInUse() {
  try {
    await fetch(`${base}/`);
    return true;
  } catch {
    return false;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForServer(child) {
  for (let i = 0; i < 120; i += 1) {
    if (child.exitCode !== null) throw new Error(`Server exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`${base}/`);
      if (response.status < 500) return;
    } catch {
      // Not listening yet.
    }
    await sleep(500);
  }
  throw new Error(`Server did not answer on ${base} within 60 seconds`);
}

function run(command, args, options) {
  return spawn(command, args, { cwd: root, stdio: "inherit", ...options });
}

function waitForExit(child) {
  return new Promise((resolve) => child.on("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0))));
}

if (await portInUse()) throw new Error(`Port ${port} already answers. Stop that server: each suite needs a fresh one.`);

const results = [];
for (const suite of suites) {
  await clearRateLimits();
  const server = run(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(port), "-H", "127.0.0.1"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "production" },
  });
  server.stdout.on("data", () => {});
  server.stderr.on("data", (chunk) => process.stderr.write(chunk));
  let code;
  try {
    await waitForServer(server);
    console.log(`\n== ${suite}`);
    const test = run(process.execPath, [join(root, suite)], { env: { ...process.env, CVA_LOCAL_URL: base } });
    code = await waitForExit(test);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    code = 1;
  } finally {
    if (server.exitCode === null) {
      server.kill("SIGTERM");
      await waitForExit(server);
    }
  }
  results.push({ suite, code });
}

for (const { suite, code } of results) console.log(`${code === 0 ? "PASS" : "FAIL"} ${suite}`);
if (results.some((result) => result.code !== 0)) process.exitCode = 1;
