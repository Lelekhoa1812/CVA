import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.CVA_LOCAL_URL);
assert.equal(base.hostname, "127.0.0.1");

const job = (id, title, stage = "saved") => ({
  _id: id, title, company: "Example", location: "Sydney", source: "fixture", listingUrl: "", applicationUrl: "",
  createdAt: "2024-01-01T00:00:00Z", updatedAt: "2024-01-01T00:00:00Z",
  track: { stage, notes: "", followUpOn: null, interviewAt: null, appliedAt: null, updatedAt: "2024-01-01T00:00:00Z", history: [] },
});

const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const register = await context.request.post(new URL("/api/auth/register", base).href, {
      headers: { Origin: base.origin }, data: { username: `historyqa${width}`, password: "synthetic-history-password" },
    });
    assert.equal(register.status(), 200);
    let secondRequests = 0;
    let release;
    const delayed = new Promise((resolve) => { release = resolve; });
    let finishRetry;
    const retryDelayed = new Promise((resolve) => { finishRetry = resolve; });
    await context.route("**/api/jobs?**", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("history") !== "1") return route.continue();
      if (!url.searchParams.has("cursor")) return route.fulfill({ json: { jobs: [job("1", "First role")], nextCursor: "cursor" } });
      secondRequests += 1;
      await delayed;
      if (secondRequests === 1) return route.fulfill({ status: 503, json: { error: "Page unavailable" } });
      await retryDelayed;
      return route.fulfill({ json: { jobs: [job("2", "Older offer", "offer")], nextCursor: null } });
    });
    const page = await context.newPage();
    await page.goto(new URL("/jobs", base).href);
    await page.getByText("First role", { exact: true }).waitFor();
    await page.getByText("Loading more jobs. Counts and search will update.").waitFor();
    assert.equal(await page.getByRole("combobox", { name: "Stage of First role" }).isDisabled(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    release();
    await page.getByText("Some jobs could not be loaded. Counts and search cover the jobs shown.").waitFor();
    assert.equal(await page.getByText("First role", { exact: true }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Try again" }).count(), 1);
    assert.equal(secondRequests, 1);
    await page.getByRole("searchbox", { name: "Search my jobs" }).fill("First");
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("Refreshing jobs. Showing previous results until loading finishes.").waitFor();
    assert.equal(await page.getByText("First role", { exact: true }).count(), 1);
    assert.equal(await page.getByRole("searchbox", { name: "Search my jobs" }).inputValue(), "First");
    finishRetry();
    await page.getByRole("link", { name: "Compare offers" }).waitFor();
    assert.equal(await page.getByRole("searchbox", { name: "Search my jobs" }).inputValue(), "First");
    await page.getByRole("searchbox", { name: "Search my jobs" }).fill("");
    await page.getByText("Older offer", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Compare offers" }).waitFor();
    assert.equal(await page.getByRole("combobox", { name: "Stage of First role" }).isEnabled(), true);
    assert.equal(await page.getByText("Loading more jobs. Counts and search will update.").count(), 0);
    console.log(`PASS ${width}px partial results, later page failure and retry affordance`);
    await context.close();
  }
} finally {
  await browser.close();
}
