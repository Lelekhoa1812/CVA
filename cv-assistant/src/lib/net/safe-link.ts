// Client-safe: no Node imports. Use for any value rendered as an href, so a stored javascript: or data: URL can never become a live link.
export function safeLinkHref(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}
