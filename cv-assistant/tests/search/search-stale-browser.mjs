import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = new URL(process.env.CVA_LOCAL_URL);
assert.equal(base.hostname, "127.0.0.1");
const fixture = {
  id: "old-job", source: "seek", title: "Old synthetic job", company: "Example Lab",
  location: "Melbourne", postedText: "Today", snippet: "Synthetic search result.",
  listingUrl: "https://jobs.example/sample", applicationUrl: "https://jobs.example/sample",
  applicationUrlType: "external", searchQueryMatch: "strong", dedupeKey: "sample", duplicateGroupKey: "sample",
};
const browser = await chromium.launch({ headless: true });
try {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    const registration = await context.request.post(new URL("/api/auth/register", base).href, {
      headers: { Origin: base.origin }, data: { username: `oldsearchqa${attempt}`, password: "synthetic-search-password" },
    });
    assert.equal(registration.status(), 200);
    await context.addInitScript(() => {
      const original = window.fetch;
      window.fetch = (input, init) => {
        if (String(input).includes("/api/search/jobs/stream") && sessionStorage.getItem("probe-phase") === "partial") {
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(JSON.stringify({
                type: "result", result: { id: "partial", source: "seek", title: "Partial synthetic job", company: "Example", location: "Melbourne", postedText: "", snippet: "", listingUrl: "https://jobs.example/partial", applicationUrl: "https://jobs.example/partial", applicationUrlType: "external", searchQueryMatch: "strong", dedupeKey: "partial", duplicateGroupKey: "partial" },
              }) + "\n"));
              init?.signal?.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")), { once: true });
            },
          });
          return Promise.resolve(new Response(stream, { status: 200, headers: { "Content-Type": "application/x-ndjson" } }));
        }
        if (String(input).includes("/api/search/jobs/stream") && sessionStorage.getItem("probe-phase") === "hold") {
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(JSON.stringify({ type: "status", phase: "starting", message: "Synthetic search started" }) + "\n"));
            },
          });
          return Promise.resolve(new Response(stream, { status: 200, headers: { "Content-Type": "application/x-ndjson" } }));
        }
        return original(input, init);
      };
    });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) return route.abort();
      if (url.pathname !== "/api/search/jobs/stream") return route.continue();
      const events = [{ type: "result", result: fixture }, { type: "complete", totalResults: 1, blockedSources: [], elapsedMs: 10 }];
      return route.fulfill({ status: 200, contentType: "application/x-ndjson", body: events.map((event) => JSON.stringify(event)).join("\n") + "\n" });
    });
    const page = await context.newPage();
    await page.goto(new URL("/search", base).href);
    await page.getByPlaceholder("Software Engineer").fill("Old search");
    await page.getByPlaceholder("Melbourne").fill("Melbourne");
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByText("Old synthetic job", { exact: true }).first().waitFor();
    await page.reload();
    await page.getByText("Old synthetic job", { exact: true }).first().waitFor();
    await page.getByPlaceholder("Software Engineer").fill("New search");
    await page.evaluate(() => sessionStorage.setItem("probe-phase", "hold"));
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByText("Synthetic search started", { exact: true }).waitFor();
    await page.reload();
    await page.getByPlaceholder("Software Engineer").waitFor();
    assert.equal(await page.getByText("Old synthetic job", { exact: true }).count(), 0);
    assert.notEqual(await page.getByPlaceholder("Software Engineer").inputValue(), "Old search");
    assert.equal(await page.evaluate(() => sessionStorage.getItem("cv-assistant.search")), null);
    await page.evaluate(() => sessionStorage.removeItem("probe-phase"));
    await page.getByPlaceholder("Software Engineer").fill("Old search");
    await page.getByPlaceholder("Melbourne").fill("Melbourne");
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByText("Old synthetic job", { exact: true }).first().waitFor();
    await page.reload();
    await page.getByText("Old synthetic job", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Reset", exact: true }).filter({ visible: true }).click();
    await page.reload();
    await page.getByPlaceholder("Software Engineer").waitFor();
    assert.equal(await page.getByText("Old synthetic job", { exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("cv-assistant.search")), null);
    await page.getByPlaceholder("Software Engineer").fill("Partial search");
    await page.getByPlaceholder("Melbourne").fill("Melbourne");
    await page.evaluate(() => sessionStorage.setItem("probe-phase", "partial"));
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).click();
    await page.getByText("Partial synthetic job", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Cancel", exact: true }).filter({ visible: true }).click();
    await page.getByRole("button", { name: "Search", exact: true }).filter({ visible: true }).waitFor();
    await page.reload();
    await page.getByText("Partial synthetic job", { exact: true }).first().waitFor();
    console.log(`PASS ${attempt}/3: new search, Reset and canceled partial results restore correctly`);
    await context.close();
  }
} finally { await browser.close(); }
