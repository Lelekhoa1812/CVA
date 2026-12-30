// Tabs that wait for the applicant: a CAPTCHA, a sign-in or a question only they can answer.
// Motivation: the agent used to close the page and ask the applicant to begin again elsewhere, then come back and press a button here.
// Logic: the tab stays open while the agent works on other jobs. It is looked at every few seconds, on this computer only. Once the obstacle is gone
// and the applicant has stopped typing, the agent carries on in that tab. If they finish the form themselves, that is recorded instead.
import type { Page } from "playwright";
import { heldValues, inspectHeldPage, type AgentResult } from "./agent";
import { showNotice } from "./chrome-session";

export const MAX_HELD_TABS = 8;
const LOOK_EVERY_MS = 3_000;
const QUIET_MS = Number(process.env.AUTO_APPLY_QUIET_MS) || 8_000;

export type HeldTab = {
  jobId: string;
  page: Page;
  result: AgentResult;
  /** The page it stopped on already has the approved answers in it. */
  filled: boolean;
  carryOn: (page: Page, filled: boolean) => Promise<void>;
  sentByUser: (confirmation: string) => Promise<void>;
  closed: (reason?: string) => Promise<void>;
  /** Asked before the agent carries on. A reason means it must not, and the tab is left to the applicant. */
  stillAllowed?: () => Promise<string | null>;
};
type Entry = HeldTab & { seen: string; since: number; before: string; busy: boolean };

declare global {
  var cvaHeldTabs: { tabs: Map<string, Entry>; timer: NodeJS.Timeout | null } | undefined;
}
const held = (globalThis.cvaHeldTabs ??= { tabs: new Map<string, Entry>(), timer: null });

export const heldCount = () => held.tabs.size;
export const heldPage = (jobId: string) => held.tabs.get(jobId)?.page;

export function noticeFor(result: AgentResult) {
  if (result.status === "ready") return "This form is filled and checked. Read it over and press Submit. It will be marked as applied for you.";
  if (result.stop === "wall") return `${result.reason} Do that here and leave the tab open. The rest carries on by itself.`;
  if (result.missing.length) return `Please answer: ${result.missing.slice(0, 4).join("; ")}. The rest carries on by itself.`;
  return `${result.reason} Finish the form here. It will be marked as applied for you.`;
}

export async function holdTab(tab: HeldTab) {
  const before = (await inspectHeldPage(tab.page).catch(() => null))?.confirmation || "";
  held.tabs.set(tab.jobId, { ...tab, seen: "", since: Date.now(), before, busy: false });
  await showNotice(tab.page, noticeFor(tab.result));
  held.timer ??= setInterval(() => void lookAtTabs(), LOOK_EVERY_MS);
}

/** The agent is shutting down and its window closes, so nothing waits for the applicant any more. */
export async function releaseHeldTabs(reason: string) {
  const entries = [...held.tabs.values()];
  held.tabs.clear();
  if (held.timer) clearInterval(held.timer);
  held.timer = null;
  await Promise.all(entries.map((entry) => entry.closed(reason).catch(() => undefined)));
}

async function look(entry: Entry) {
  if (entry.page.isClosed()) {
    held.tabs.delete(entry.jobId);
    return entry.closed();
  }
  const now = await inspectHeldPage(entry.page).catch(() => null);
  if (!now) return; // It is loading; look again next time.
  if (now.confirmation && now.confirmation !== entry.before) {
    held.tabs.delete(entry.jobId);
    await showNotice(entry.page, "");
    return entry.sentByUser(now.confirmation);
  }
  const { result } = entry;
  const cleared = !now.blockers.length && (result.stop === "wall" || (result.stop === "gap" && result.missing.length > 0 && !now.missing.length));
  const values = `${now.url}|${await heldValues(now.form)}`;
  if (values !== entry.seen) {
    // A new page loses the note, so it is put back.
    if (entry.seen && !values.startsWith(entry.seen.split("|")[0] + "|")) await showNotice(entry.page, noticeFor(result));
    entry.seen = values;
    entry.since = Date.now();
    return;
  }
  if (!cleared || Date.now() - entry.since < QUIET_MS) return;
  held.tabs.delete(entry.jobId);
  await showNotice(entry.page, "");
  const refusal = await entry.stillAllowed?.();
  if (refusal) return entry.closed(refusal);
  return entry.carryOn(entry.page, entry.filled);
}

async function lookAtTabs() {
  await Promise.all([...held.tabs.values()].filter((entry) => !entry.busy).map(async (entry) => {
    entry.busy = true;
    await look(entry).catch((error) => console.warn("auto-apply: a waiting tab could not be read", error instanceof Error ? error.message.split("\n")[0] : error));
    entry.busy = false;
  }));
  if (!held.tabs.size && held.timer) {
    clearInterval(held.timer);
    held.timer = null;
  }
}
