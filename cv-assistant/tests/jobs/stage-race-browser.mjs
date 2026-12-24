import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.CVA_LOCAL_URL);
assert.equal(base.hostname, "127.0.0.1");
const job = (id, title, tracked = true) => ({
  _id: id, title, company: "Example", location: "Sydney", source: "fixture", listingUrl: "", applicationUrl: "",
  createdAt: "2024-01-01T00:00:00Z", updatedAt: "2024-01-01T00:00:00Z",
  ...(tracked ? { track: { stage: "saved", notes: "", followUpOn: null, interviewAt: null, appliedAt: null, updatedAt: "2024-01-01T00:00:00Z", history: [] } } : {}),
});
const browser = await chromium.launch({ headless: true });
try {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    const registration = await context.request.post(new URL("/api/auth/register", base).href, {
      headers: { Origin: base.origin }, data: { username: `stageqa${attempt}`, password: "synthetic-stage-password" },
    });
    assert.equal(registration.status(), 200);
    let release;
    let started;
    const delayed = new Promise((resolve) => { release = resolve; });
    const patchStarted = new Promise((resolve) => { started = resolve; });
    let tracked = false;
    await context.route("**/api/jobs**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "PATCH" && url.pathname === "/api/jobs/old") {
        started();
        await delayed;
        return route.fulfill({ status: 503, json: { error: "Stage update failed" } });
      }
      if (request.method() === "PATCH" && url.pathname === "/api/jobs/new") {
        tracked = true;
        return route.fulfill({ json: { job: job("new", "New role") } });
      }
      if (url.pathname !== "/api/jobs") return route.continue();
      if (url.searchParams.get("scope") === "found") return route.fulfill({ json: { jobs: [job("new", "New role", false)] } });
      if (url.searchParams.get("history") === "1") return route.fulfill({ json: { jobs: [job("old", "Old role"), ...(tracked ? [job("new", "New role")] : [])], nextCursor: null } });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(new URL("/jobs", base).href);
    await page.getByRole("combobox", { name: "Stage of Old role" }).selectOption("applied");
    await patchStarted;
    await page.getByRole("button", { name: "Recent found jobs" }).click();
    await page.getByRole("button", { name: "Track", exact: true }).click();
    await page.getByText("New role is now in your active jobs.").waitFor();
    await page.getByRole("button", { name: /^Active / }).click();
    await page.getByText("New role", { exact: true }).waitFor();
    release();
    await page.getByText("Stage update failed").waitFor();
    assert.equal(await page.getByText("New role", { exact: true }).count(), 1);
    assert.equal(await page.getByRole("combobox", { name: "Stage of Old role" }).inputValue(), "saved");
    console.log(`PASS ${attempt}/3: failed stage edit restores that stage and retains the newly tracked job`);
    await context.close();
  }
} finally { await browser.close(); }
