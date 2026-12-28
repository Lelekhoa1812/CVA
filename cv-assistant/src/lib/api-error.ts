/** Turns an API error string into a sentence a person can act on. The API body stays as the route sent it. */
export function apiErrorText(error: unknown, fallback: string) {
  const text = typeof error === "string" ? error.trim() : "";
  if (!text) return fallback;
  if (/^unauthorized$/i.test(text)) return "Your session has ended. Sign in, then try again.";
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(text)) return "Could not reach the server. Check your connection and try again.";
  return text;
}
