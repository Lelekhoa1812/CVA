import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.CVA_LOCAL_URL);
assert.equal(base.hostname, "127.0.0.1");
const fixture = {
  id: "sample-1", source: "seek", title: "Synthetic research engineer", company: "Example Lab",
  location: "Melbourne", postedText: "Today", snippet: "Synthetic search result.",
  listingUrl: "https://jobs.example/sample", applicationUrl: "https://jobs.example/sample",
  applicationUrlType: "external", searchQueryMatch: "strong", dedupeKey: "sample", duplicateGroupKey: "sample",
};
const browser = await chromium.launch({ headless: true });
try {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    const registration = await context.request.post(new URL("/api/auth/register", base).href, {
      headers: { Origin: base.origin }, data: { username: `streamqa${attempt}`, password: "synthetic-search-password" },
    });
    assert.equal(registration.status(), 200);
    let scenario = "interrupted";
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) return route.abort();
      if (url.pathname !== "/api/search/jobs/stream") return route.continue();
      const events = [
        { type: "result", result: fixture },
        { type: "source-progress", source: "linkedin", status: "error", pagesScanned: 0, resultsFound: 0, failureReason: "timeout" },
        { type: "error", source: "linkedin", message: "Source timeout", failureReason: "timeout" },
      ];
      if (scenario === "complete") events.push({ type: "complete", totalResults: 1, blockedSources: [], elapsedMs: 200 });
      if (scenario === "fatal") events.push({ type: "error", fatal: true, message: "Synthetic worker failure" });
      if (scenario === "global") events.push({ type: "error", message: "Synthetic global error" });
      return route.fulfill({ status: 200, contentType: "application/x-ndjson", body: events.map((event) => JSON.stringify(event)).join("\n") + "\n" });
    });
    const page = await context.newPage();
    await page.goto(new URL("/search", base).href);
    await page.getByPlaceholder("Software Engineer").fill("Research engineer");
    await page.getByPlaceholder("Melbourne").fill("Melbourne");
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByText("Synthetic research engineer", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).waitFor();
    await page.getByRole("alert").filter({ hasText: "The search ended early" }).waitFor();
    scenario = "complete";
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByText("Search finished with 1 job.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("alert").filter({ hasText: "The search ended early" }).count(), 0);
    scenario = "fatal";
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByRole("alert").filter({ hasText: "Synthetic worker failure" }).waitFor();
    assert.equal(await page.getByRole("alert").filter({ hasText: "The search ended early" }).count(), 0);
    scenario = "global";
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByRole("alert").filter({ hasText: "Synthetic global error" }).waitFor();
    assert.equal(await page.getByRole("alert").filter({ hasText: "The search ended early" }).count(), 0);
    console.log(`PASS ${attempt}/3: partial EOF, complete, fatal and global error streams show the right status`);
    await context.close();
  }
} finally { await browser.close(); }
