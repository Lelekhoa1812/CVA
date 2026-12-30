// Motivation vs Logic:
// Motivation: letters, job descriptions and search results are kept in the browser so a reload never loses them. After a session expired, the next
// person to sign in on that browser saw them.
// Logic: the browser remembers whose drafts it holds, by the account's stored name (not lower-cased, so "Alex" and "alex" are different owners). When a
// different account signs in, the app's keys are removed first.
import { clearAppStorage } from "@/lib/browser-storage";

const OWNER = "cv-assistant.owner";

export function clearDrafts() {
  clearAppStorage();
}

export function draftOwner() {
  try { return window.localStorage.getItem(OWNER); } catch { return null; }
}

/** Call when an account has just signed in, with the name the server stored for it. Returns true when it is the one the drafts belong to. */
export function claimDrafts(username: string) {
  const name = username.trim();
  const same = draftOwner() === name;
  if (!same) clearDrafts();
  rememberOwner(name);
  return same;
}

export function rememberOwner(username: string) {
  try { window.localStorage.setItem(OWNER, username.trim()); } catch { /* storage can be blocked */ }
}
