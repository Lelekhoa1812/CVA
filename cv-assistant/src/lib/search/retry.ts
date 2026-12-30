import type { JobSearchResult, SearchRequest, SearchSource, SourceProgressState } from "@/lib/search/types";

/** Shared by the search stream and the page so a retry is recognized without duplicating the sentence. */
export const AUTOMATIC_RETRY_MESSAGE = "Temporary error. Retrying automatically…";

/** Only a board that failed or timed out is offered again. One that blocked the search is left alone. */
export function canRetrySource(progress: Pick<SourceProgressState, "status">, searching: boolean) {
  return !searching && progress.status === "error";
}

/** The same search, asking that one board only. */
export function oneSourceRequest(request: SearchRequest, source: SearchSource): SearchRequest {
  return { ...request, selectedSources: [source] };
}

/** Adds a result from a retried board unless it is already listed. Returns the same list when nothing is new. */
export function addResult(current: JobSearchResult[], incoming: JobSearchResult) {
  return current.some((item) => item.id === incoming.id || item.dedupeKey === incoming.dedupeKey) ? current : [...current, incoming];
}
