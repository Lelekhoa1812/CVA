import type { Browser, Page } from "playwright-core";
import { PAGE_MM } from "./bind";
import type { PageSize } from "./types";

// Motivation vs Logic:
// Motivation: Chromium here runs a page whose styles a model may have written, inside a function that holds secrets.
// Logic: a new browser per job with a short list of environment variables, page scripts off, offline, every request aborted, service workers
// blocked and time limits on each action. The insecure flags that the serverless package adds by default are removed.
// Font hinting is off everywhere: on Linux it moves letters to whole pixels, and spaced headings then read back as broken words.
// Limit: Chromium's own sandbox cannot run inside a Vercel function, so the allowlists in sanitise.ts are the first line of defence.

export class ChromiumUnavailable extends Error {}

const UNSAFE_FLAGS = /^--(disable-web-security|allow-running-insecure-content|disable-site-isolation-trials|remote-debugging|headless)/;
const PASS_ENV = ["PATH", "HOME", "TMPDIR", "FONTCONFIG_PATH", "FONTCONFIG_FILE", "LD_LIBRARY_PATH", "LANG", "DISPLAY", "XDG_CACHE_HOME"];

function browserEnv(): Record<string, string> {
  return Object.fromEntries(PASS_ENV.flatMap((name) => (process.env[name] ? [[name, process.env[name] as string]] : [])));
}

const onServerless = () => Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) && process.platform === "linux";

async function launch(): Promise<Browser> {
  try {
    if (process.env.DOCUMENTS_CHROMIUM === "off") throw new Error("turned off");
    const { chromium } = await import("playwright-core");
    if (onServerless()) {
      const serverless = (await import("@sparticuz/chromium")).default;
      serverless.setGraphicsMode = false;
      const executablePath = await serverless.executablePath();
      return await chromium.launch({ executablePath, args: serverless.args.filter((flag) => !UNSAFE_FLAGS.test(flag)), headless: true, env: browserEnv(), timeout: 45_000 });
    }
    return await chromium.launch({ headless: true, args: ["--font-render-hinting=none"], env: browserEnv(), timeout: 30_000, ...(process.env.DOCUMENTS_CHROMIUM_PATH ? { executablePath: process.env.DOCUMENTS_CHROMIUM_PATH } : {}) });
  } catch (error) {
    throw new ChromiumUnavailable(error instanceof Error ? error.message.split("\n")[0] : "Chromium did not start");
  }
}

export type Measure = {
  leaves: Array<{ text: string; role: string; size: number; colour: number[]; background: number[]; tracking: number; hidden: boolean; rects: Array<[number, number, number, number]> }>;
  overflow: string[];
  width: number;
  /** Where the row with a side panel starts, in millimetres. */
  panelTop: number;
  /** Tall gaps left under a short column that has a longer one beside it and more rows below. */
  holes: Array<{ after: string; mm: number }>;
};

// Runs in the page through the debugging protocol, which works while page scripts are off. Kept as text so the bundler cannot alter it.
const MEASURE = `(() => {
  const parse = (value) => { const n = (value.match(/[\\d.]+/g) || []).map(Number); if (/^color\\(srgb/.test(value)) return [n[0]*255, n[1]*255, n[2]*255, n[3] === undefined ? 1 : n[3]]; return [n[0]||0, n[1]||0, n[2]||0, n[3] === undefined ? 1 : n[3]]; };
  const over = (top, under) => [0,1,2].map((i) => top[i]*top[3] + under[i]*(1-top[3])).concat(1);
  const backdrop = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { if (e.dataset.surface) { const own = parse(getComputedStyle(e).backgroundColor); stack.push(own[3] === 1 ? own : parse(e.dataset.surface)); break; } const c = parse(getComputedStyle(e).backgroundColor); if (c[3] > 0) stack.push(c); if (c[3] === 1) break; } let base = [255,255,255,1]; for (const c of stack.reverse()) base = over(c, base); return base; };
  const width = document.documentElement.clientWidth;
  const leaves = []; const overflow = [];
  for (const el of document.querySelectorAll('[data-role]')) {
    const s = getComputedStyle(el); const range = document.createRange(); range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => { const spare = Math.max(0, r.height - parseFloat(s.fontSize)*1.15)/2; return [r.left, r.top + scrollY + spare, r.right, r.bottom + scrollY - spare]; });
    const back = backdrop(el); const colour = over(parse(s.color), back); const size = parseFloat(s.fontSize);
    leaves.push({ text: el.textContent, role: el.dataset.role, size: size*0.75, colour: colour.slice(0,3), background: back.slice(0,3), tracking: s.letterSpacing === 'normal' ? 0 : parseFloat(s.letterSpacing)/size, hidden: !rects.length || s.visibility !== 'visible' || Number(s.opacity) < 0.5, rects });
    if (rects.some((r) => r[0] < 4 || r[2] > width - 4)) overflow.push(el.textContent.slice(0, 60));
  }
  for (const el of document.querySelectorAll('.page *')) { if (getComputedStyle(el).display !== 'inline' && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) overflow.push(el.textContent.trim().slice(0, 60)); }
  const panel = document.querySelector('[data-panel]');
  const holes = [];
  for (const row of document.querySelectorAll('.page .row:not(:last-child)')) {
    const cells = [...row.children].flatMap((cell) => { const words = [...cell.querySelectorAll('[data-role]')].filter((el) => el.getClientRects().length); if (!words.length) return []; const last = words.reduce((a, b) => b.getBoundingClientRect().bottom >= a.getBoundingClientRect().bottom ? b : a); return [{ cell, text: last.textContent.trim().slice(0, 60), bottom: last.getBoundingClientRect().bottom }]; });
    const lowest = Math.max(...cells.map((item) => item.bottom));
    for (const item of cells) { const mm = (lowest - item.bottom) * 25.4 / 96; if (mm > 45 && item.cell.clientWidth * 25.4 / 96 > 45 && parse(getComputedStyle(item.cell).backgroundColor)[3] === 0) holes.push({ after: item.text, mm }); }
  }
  return { leaves, holes, overflow: [...new Set(overflow)].slice(0, 5), width, panelTop: panel ? (panel.getBoundingClientRect().top + scrollY) * 25.4 / 96 : 0 };
})()`;

export type PageSession = { measure(html: string): Promise<Measure>; print(html: string): Promise<{ pdf: Buffer; measure(): Promise<Measure> }> };

/** Opens Chromium, runs the task, and always closes it. */
export async function withChromium<T>(size: PageSize, signal: AbortSignal | undefined, task: (session: PageSession) => Promise<T>): Promise<T> {
  signal?.throwIfAborted();
  const browser = await launch();
  const stop = () => void browser.close().catch(() => undefined);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const [width, height] = PAGE_MM[size].map((mm) => Math.round((mm / 25.4) * 96));
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true, serviceWorkers: "block", acceptDownloads: false, viewport: { width, height }, locale: "en-AU" });
    context.setDefaultTimeout(20_000);
    await context.route("**/*", (route) => route.abort());
    const page: Page = await context.newPage();
    await page.emulateMedia({ media: "print", colorScheme: "light" });
    return await task({
      async measure(html) {
        await page.setContent(html, { waitUntil: "load", timeout: 20_000 });
        await page.evaluate("document.fonts.ready.then(() => true)");
        return page.evaluate(MEASURE) as Promise<Measure>;
      },
      async print(html) {
        await page.setContent(html, { waitUntil: "load", timeout: 20_000 });
        await page.evaluate("document.fonts.ready.then(() => true)");
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: false });
        return { pdf, measure: () => page.evaluate(MEASURE) as Promise<Measure> };
      },
    });
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener("abort", stop);
    await browser.close().catch(() => undefined);
  }
}
