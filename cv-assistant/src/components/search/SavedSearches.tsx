"use client";
import Link from "next/link";
import { useState } from "react";
import Icon from "@/components/app/Icon";
import { niceDate, Problem } from "@/components/jobs/shared";
import { Switch } from "@/components/ui/switch";
import { api, messageOf, useApi } from "@/lib/client";
import { MAX_ALERTS, PAUSE_AFTER_DAYS } from "@/lib/search/alert-limits";
import type { SearchRequest } from "@/lib/search/types";

type Saved = { id: string; request: SearchRequest; totalResults: number; ranAt: string; alert: { newCount: number; checkedAt: string; quiet: string[] } | null };
/** Runs an earlier search again, where only results that no earlier search found are shown, and switches its alerts on or off. */
export default function SavedSearches({ disabled, onRun }: { disabled: boolean; onRun: (request: SearchRequest) => void }) {
  const { data, error, reload, setData } = useApi<{ searches: Saved[] }>("/api/searches");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState({ id: "", text: "" });
  const [retryAlert, setRetryAlert] = useState<(() => void) | null>(null);
  if (error) return <Problem message={error} onRetry={reload} />;
  if (!data?.searches.length) return null;
  async function change(item: Saved, on: boolean) {
    setBusy(item.id);
    setProblem({ id: "", text: "" });
    setRetryAlert(null);
    try {
      await api(`/api/searches/${item.id}`, { method: "PATCH", body: { alert: on } });
      setData((current) => current && { searches: current.searches.map((other) => (other.id === item.id ? { ...other, alert: on ? { newCount: 0, checkedAt: other.ranAt, quiet: [] } : null } : other)) });
    } catch (reason) {
      setProblem({ id: item.id, text: messageOf(reason) });
      setRetryAlert(() => () => void change(item, on));
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="panel p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Recent searches</h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">Run one again to see only the jobs that are new since last time. Or switch on alerts and we check it for you once a day.</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {data.searches.map((item) => {
          const name = `${item.request.jobTitle}, ${item.request.location}`;
          return (
            <li key={item.id} className="min-w-0 rounded-2xl border border-border">
              <button type="button" disabled={disabled} onClick={() => onRun(item.request)} className="flex min-h-14 w-full items-center gap-3 rounded-t-xl px-3 py-2 text-left hover:bg-[hsl(var(--surface-2))] disabled:cursor-not-allowed">
                <Icon name="clock" className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{name}</span><span className="block text-xs text-muted-foreground">{niceDate(item.ranAt)}, {item.totalResults} found</span></span>
              </button>
              <div className="flex min-h-12 items-center justify-between gap-3 border-t border-border px-3">
                {item.alert?.newCount
                  ? <Link href="/search/new" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline" aria-label={`See ${item.alert.newCount} new for ${name}`}>{item.alert.newCount} new</Link>
                  : <span className="text-sm text-muted-foreground">{item.alert ? "Alerts on, nothing new yet" : "Alerts off"}</span>}
                <Switch checked={Boolean(item.alert)} disabled={Boolean(busy)} onCheckedChange={(on) => void change(item, on)} aria-label={`Alerts for ${name}`} />
              </div>
              {problem.id === item.id ? (
                <div className="px-3 pb-3">
                  <Problem message={problem.text} onRetry={retryAlert ? () => retryAlert() : undefined} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">You can have alerts on {MAX_ALERTS} searches. New jobs show here and on Home. We do not send emails. Alerts pause if you do not open CV Assistant for {PAUSE_AFTER_DAYS} days, and start again when you come back.</p>
    </section>
  );
}
