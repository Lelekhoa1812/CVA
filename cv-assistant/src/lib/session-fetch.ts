/** The browser's own fetch, even while AuthFetchGuard is watching for an ended session. */
let original: typeof fetch | null = null;
export const setRawFetch = (value: typeof fetch | null) => { original = value; };
export const rawFetch: typeof fetch = (...args) => (original || window.fetch).apply(window, args);
