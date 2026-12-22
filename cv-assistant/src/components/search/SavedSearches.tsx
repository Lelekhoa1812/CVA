"use client";
import Icon from "@/components/app/Icon";
import { niceDate } from "@/components/jobs/shared";
import { useApi } from "@/lib/client";
import type { SearchRequest } from "@/lib/search/types";

type Saved = { id: string; request: SearchRequest; totalResults: number; ranAt: string };
/** Runs an earlier search again. Only results that no earlier search found are shown. */
export default function SavedSearches({ disabled, onRun }: { disabled: boolean; onRun: (request: SearchRequest) => void }) {
  const { data } = useApi<{ searches: Saved[] }>("/api/searches");
  if (!data?.searches.length) return null;
  return (
    <section className="panel p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Recent searches</h2>
      <p className="mt-1 text-sm text-muted-foreground">Run one again to see only the jobs that are new since last time.</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {data.searches.slice(0, 6).map((item) => (
          <li key={item.id}>
            <button type="button" disabled={disabled} onClick={() => onRun(item.request)} className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-border px-3 py-2 text-left hover:border-primary/50 hover:bg-muted/50 disabled:opacity-50">
              <Icon name="clock" className="h-4 w-4 text-muted-foreground" />
              <span className="min-w-0"><span className="block truncate text-sm font-medium">{item.request.jobTitle}, {item.request.location}</span><span className="block text-xs text-muted-foreground">{niceDate(item.ranAt)}, {item.totalResults} found</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
