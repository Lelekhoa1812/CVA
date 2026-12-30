// Motivation vs Logic:
// Motivation: clients and the pages branched on message text, which changes with wording and language.
// Logic: every error body keeps `error` (the sentence for a person) and adds `code`, a fixed word derived from the HTTP status.

const CODES: Record<number, string> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  413: "payload_too_large",
  415: "unsupported_media_type",
  422: "unprocessable",
  428: "precondition_required",
  429: "rate_limited",
  500: "server_error",
  502: "bad_gateway",
  503: "unavailable",
  504: "gateway_timeout",
};

/** The stable code for an HTTP error status. A status the table does not list falls back to its class. */
export function errorCodeFor(status: number): string {
  if (CODES[status]) return CODES[status];
  if (status >= 500) return "server_error";
  if (status >= 400) return "client_error";
  return "error";
}

export const ERROR_CODES: readonly string[] = [...new Set([...Object.values(CODES), "client_error", "server_error"])];
