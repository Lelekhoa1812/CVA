// Motivation vs Logic:
// Motivation: letters, job descriptions and search results are kept in the browser so a reload never loses them. After a session expired, the next
// person to sign in on that browser saw them.
// Logic: the browser remembers whose drafts it holds. When a different account signs in, they are removed first.
const PREFIX = "cv-assistant.";
const OWNER = `${PREFIX}owner`;

export function clearDrafts() {
  for (const storage of ["localStorage", "sessionStorage"] as const) {
    try {
      for (const key of Object.keys(window[storage])) if (key.startsWith(PREFIX)) window[storage].removeItem(key);
    } catch {
      // Storage can be blocked, and then there is nothing to clear.
    }
  }
}

export function draftOwner() {
  try { return window.localStorage.getItem(OWNER); } catch { return null; }
}

/** Call when an account has just signed in. Returns true when it is the one the drafts belong to. */
export function claimDrafts(username: string) {
  const name = username.trim().toLowerCase();
  const same = draftOwner() === name;
  if (!same) clearDrafts();
  rememberOwner(name);
  return same;
}

export function rememberOwner(username: string) {
  try { window.localStorage.setItem(OWNER, username.trim().toLowerCase()); } catch { /* storage can be blocked */ }
}
