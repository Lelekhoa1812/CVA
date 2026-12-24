import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.CVA_LOCAL_URL);
assert.equal(base.hostname, "127.0.0.1");
const job = (id, title, stage = "saved") => ({
  _id: id, title, company: "Example", location: "Sydney", source: "fixture", listingUrl: "", applicationUrl: "",
  createdAt: "2024-01-01T00:00:00Z", updatedAt: "2024-01-01T00:00:00Z",
  ...(stage ? { track: { stage, notes: "", followUpOn: null, interviewAt: null, appliedAt: null, updatedAt: "2024-01-01T00:00:00Z", history: [] } } : {}),
});

const browser = await chromium.launch({ headless: true });
try {
  for (const scenario of ["later", "first"]) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
      const register = await context.request.post(new URL("/api/auth/register", base).href, {
        headers: { Origin: base.origin }, data: { username: `staleqa${scenario}${attempt}`, password: "synthetic-stale-password" },
      });
      assert.equal(register.status(), 200);
      let refresh = false;
      await context.route("**/api/jobs**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname === "/api/jobs/new-found" && request.method() === "PATCH") {
          refresh = true;
          return route.fulfill({ json: { job: job("new-found", "New tracked role") } });
        }
        if (url.pathname !== "/api/jobs") return route.continue();
        if (url.searchParams.get("scope") === "found") return route.fulfill({ json: { jobs: [job("new-found", "New tracked role", null)] } });
        if (url.searchParams.get("history") !== "1") return route.continue();
        if (!refresh) return route.fulfill({ json: { jobs: [job("old", "Old role")], nextCursor: null } });
        if (!url.searchParams.has("cursor") && scenario === "later") return route.fulfill({ json: { jobs: [job("new-found", "New tracked role")], nextCursor: "next" } });
        return route.fulfill({ status: 503, json: { error: "Page unavailable" } });
      });
      const page = await context.newPage();
      await page.goto(new URL("/jobs", base).href);
      await page.getByText("Old role", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Recent found jobs" }).click();
      await page.getByText("New tracked role", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Track", exact: true }).click();
      await page.getByText(scenario === "later" ? "Some jobs could not be loaded. Counts and search cover the jobs shown." : "Refresh failed. Showing previous results, which may be out of date.").waitFor();
      await page.getByRole("button", { name: /^Active / }).click();
      assert.equal(await page.getByText("Old role", { exact: true }).count(), scenario === "first" ? 1 : 0);
      assert.equal(await page.getByText("New tracked role", { exact: true }).count(), scenario === "later" ? 1 : 0);
      console.log(`PASS ${scenario} failure ${attempt}/3: visible rows and status match the refresh state`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}
