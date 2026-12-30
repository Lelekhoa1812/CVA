// The applicant's own application browser: one Chrome window with its own profile, kept between runs.
// Motivation: a fresh browser for every application had no sign-ins, and it closed as soon as a form needed the applicant, who then started again.
// Logic: one persistent profile per account, separate from the everyday Chrome profile, stays open. A sign-in made once lasts, and a tab that needs
// the applicant is left exactly as it is. The browser is not disguised: a site that refuses automation is left to the applicant.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";
import { guardBrowserContext } from "@/lib/net/browser-guard";

declare global {
  var cvaChrome: Map<string, Promise<BrowserContext>> | undefined;
}
const open: Map<string, Promise<BrowserContext>> = (globalThis.cvaChrome ??= new Map());

export const profileDir = (userId: string) => path.join(process.env.AUTO_APPLY_PROFILE_DIR || path.join(os.homedir(), ".cv-assistant", "chrome"), userId.replace(/[^a-z0-9]/gi, ""));

async function launch(userId: string): Promise<BrowserContext> {
  const { chromium } = await import("playwright");
  const dir = profileDir(userId);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const options = { headless: process.env.AUTO_APPLY_BROWSER_HEADLESS === "true", viewport: null, args: ["--window-size=1280,960"] };
  const context = await (process.env.AUTO_APPLY_BROWSER_PATH
    ? chromium.launchPersistentContext(dir, { ...options, executablePath: process.env.AUTO_APPLY_BROWSER_PATH })
    : chromium.launchPersistentContext(dir, { ...options, channel: "chrome" }).catch(() => chromium.launchPersistentContext(dir, options)));
  // Employer pages must not steer the applicant's browser to private, loopback or metadata addresses (see net/browser-guard.ts).
  await guardBrowserContext(context);
  context.on("close", () => open.delete(userId));
  return context;
}

/** The account's application browser, opened on first use. */
export async function applicationBrowser(userId: string): Promise<BrowserContext> {
  const current = open.get(userId) ?? launch(userId);
  open.set(userId, current);
  try {
    return await current;
  } catch (error) {
    open.delete(userId);
    throw error;
  }
}

export async function closeApplicationBrowsers() {
  await Promise.all([...open.values()].map((entry) => entry.then((context) => context.close()).catch(() => undefined)));
}

const NOTICE_ID = "cva-notice";
/** A small note on a tab that waits for the applicant. It sits in a shadow root, so it never counts as text of the employer's page. */
export async function showNotice(page: Page, message: string) {
  await page.evaluate(({ id, message }) => {
    document.getElementById(id)?.remove();
    if (!message) return;
    const host = document.createElement("div");
    host.id = id;
    host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647";
    const root = host.attachShadow({ mode: "closed" });
    const box = document.createElement("div");
    box.setAttribute("role", "status");
    box.style.cssText = "max-width:320px;padding:14px 16px;border-radius:12px;background:#0b1b2b;color:#fff;font:14px/1.5 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)";
    const title = document.createElement("strong");
    title.textContent = "CV Assistant needs you";
    const body = document.createElement("div");
    body.textContent = message;
    box.append(title, body);
    root.append(box);
    document.documentElement.append(host);
  }, { id: NOTICE_ID, message }).catch(() => undefined);
}
