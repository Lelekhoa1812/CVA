// Motivation vs Logic:
// Motivation: sign-out cleared drafts but left other keys the app writes, such as the cva: keys (shared job, new-job marker, unsaved text) and the
// profile marker, so the next person on a shared computer could still see some of them.
// Logic: every key the app writes starts with one of the prefixes below. Sign-out removes those from both kinds of browser storage. The theme is a
// device preference, not a person's data, so it is not under these prefixes and stays. Tests fail if a new write uses another key.
export const APP_STORAGE_PREFIXES = ["cv-assistant.", "cv-assistant:", "cva:"] as const;

export function isAppStorageKey(key: string): boolean {
  return APP_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Removes every key the app writes for a person, from local and session storage. Storage can be blocked, and then there is nothing to clear. */
export function clearAppStorage() {
  if (typeof window === "undefined") return;
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[name];
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key): key is string => key !== null);
      for (const key of keys) if (isAppStorageKey(key)) storage.removeItem(key);
    } catch {
      // Storage can be blocked, and then there is nothing to clear.
    }
  }
}
