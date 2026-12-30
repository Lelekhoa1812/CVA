import { SOURCE_LABELS, type SearchSource, type SourceProgressState } from "@/lib/search/types";
import { cn } from "@/lib/utils";
import { canRetrySource } from "@/lib/search/retry";
import { sourceFailureCopy, sourceVisualClass, sourceVisualLabel, sourceVisualStatus } from "@/components/search/labels";

type SourceRailProps = {
  sources: SearchSource[];
  sourceProgress: Record<SearchSource, SourceProgressState>;
  isSearching: boolean;
  statusMessage: string;
  summary: { totalResults: number; elapsedMs: number } | null;
  onRetry: (source: SearchSource) => void;
};

function sourceProgressCopy(visual: ReturnType<typeof sourceVisualStatus>, progress: SourceProgressState) {
  if (visual === "retrying") return "Trying this platform again. Matches already found stay listed.";
  if (visual === "error") return sourceFailureCopy(progress.failureReason);
  return progress.message || "Queued";
}

function formatElapsed(elapsedMs: number) {
  if (elapsedMs < 1000) return `${elapsedMs} ms`;
  return `${(elapsedMs / 1000).toFixed(1)} s`;
}

export default function SourceRail({
  sources,
  sourceProgress,
  isSearching,
  statusMessage,
  summary,
  onRetry,
}: SourceRailProps) {
  const headline = isSearching ? "Searching" : summary ? "Finished" : "Ready";

  return (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0" role="status" aria-live="polite" aria-atomic="true">
        <h2 className="text-foreground text-base font-semibold">{headline}</h2>
        <p className="text-muted-foreground mt-1 break-words text-sm leading-6">{statusMessage}</p>
        {summary ? (
          <p className="text-muted-foreground mt-3 text-sm">
            Finished in <span className="text-foreground font-semibold">{formatElapsed(summary.elapsedMs)}</span>
            {" with "}
            <span className="text-foreground font-semibold">{summary.totalResults}</span> {summary.totalResults === 1 ? "result" : "results"}.
          </p>
        ) : null}
      </div>

      {isSearching || summary ? <ul className="min-w-0 divide-y divide-border">
        {sources.map((source) => {
          const progress = sourceProgress[source];
          const visual = sourceVisualStatus(progress);
          return (
            <li
              key={source}
              className="min-w-0 py-3"
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 shrink-0 rounded-full bg-current",
                      visual === "retrying" && "motion-safe:animate-pulse",
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate text-sm font-semibold">{SOURCE_LABELS[source]}</span>
                </span>
                <span className={cn("status-chip shrink-0", sourceVisualClass(visual))}>
                  {sourceVisualLabel(visual)}
                </span>
              </div>
              <p className="mt-1 break-words text-xs leading-5 opacity-80">
                {progress.pagesScanned} {progress.pagesScanned === 1 ? "page" : "pages"}
                {" · "}
                {progress.resultsFound} {progress.resultsFound === 1 ? "match" : "matches"}
              </p>
              <p className="mt-1 break-words text-xs leading-5 opacity-80">{sourceProgressCopy(visual, progress)}</p>
              {progress.message && progress.blockedReason ? (
                <p className="mt-1 break-words text-xs leading-5 opacity-80">{progress.blockedReason}</p>
              ) : null}
              {canRetrySource(progress, isSearching) ? (
                <button type="button" className="button-secondary mt-2 min-h-11" onClick={() => onRetry(source)} aria-label={`Try ${SOURCE_LABELS[source]} again`}>
                  Try again
                </button>
              ) : null}
            </li>
          );
        })}
      </ul> : null}
    </div>
  );
}
