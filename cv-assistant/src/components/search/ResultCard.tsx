"use client";
import Link from "next/link";
import { useState } from "react";
import Icon from "@/components/app/Icon";
import { api, messageOf } from "@/lib/client";
import { safeLinkHref } from "@/lib/net/safe-link";
import { postedLabel } from "@/lib/search/filters";
import { SOURCE_LABELS, type JobSearchResult } from "@/lib/search/types";

type ResultCardProps = {
  result: JobSearchResult;
  duplicateCount: number;
  archived: boolean;
  onToggleArchive: (duplicateGroupKey: string) => void;
};

export default function ResultCard({ result, duplicateCount, archived, onToggleArchive }: ResultCardProps) {
  const [tracked, setTracked] = useState(Boolean(result.tracked));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function track() {
    setBusy(true);
    setError("");
    try {
      await api("/api/jobs", { body: { leadKey: result.dedupeKey, title: result.title, company: result.company, location: result.location, url: result.listingUrl || "", applyUrl: result.applicationUrl || "", source: result.source, snippet: result.snippet.slice(0, 2_000) } });
      setTracked(true);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }
  const meta = [SOURCE_LABELS[result.source], postedLabel(result.postedText), result.searchQueryMatch === "strong" ? "Close match" : "", duplicateCount > 1 ? `Listed ${duplicateCount} times` : ""].filter(Boolean);
  return (
    <article className="flex min-w-0 flex-col rounded-2xl border border-border p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words font-semibold leading-6">{result.title}</h3>
        {result.seenBefore === false ? <span className="status-chip status-info">New</span> : null}
      </div>
      <p className="mt-0.5 break-words text-sm">{[result.company, result.location].filter(Boolean).join(", ") || "Company not listed"}</p>
      <p className="mt-0.5 text-sm text-muted-foreground">{meta.join(" · ")}</p>
      {result.snippet ? <p className="mt-2 line-clamp-3 break-words text-sm leading-6 text-muted-foreground">{result.snippet}</p> : null}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {tracked ? <Link href={result.leadId ? `/jobs/${result.leadId}` : "/jobs"} className="button-secondary"><Icon name="check" className="h-4 w-4" /> In my jobs</Link> : <button type="button" className="button-primary" disabled={busy} onClick={() => void track()}>{busy ? "Adding…" : "Track"}</button>}
        {result.leadId ? <><Link href={`/resume?job=${result.leadId}`} className="button-secondary">Tailor resume</Link><Link href={`/generate?job=${result.leadId}`} className="button-secondary">Write letter</Link></> : null}
        <a href={safeLinkHref(result.applicationUrl || result.listingUrl)} target="_blank" rel="noreferrer" className="button-quiet" aria-label={`Open the advert for ${result.title}`}>Open <Icon name="link" className="h-4 w-4" /></a>
        {duplicateCount > 1 ? <button type="button" className="button-quiet" onClick={() => onToggleArchive(result.duplicateGroupKey)}>{archived ? "Show copies" : "Hide copies"}</button> : null}
      </div>
      {error ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[hsl(var(--danger))]">
          <span>{error}</span>
          <button type="button" className="button-secondary min-h-11" disabled={busy} onClick={() => void track()}>Try again</button>
        </div>
      ) : null}
    </article>
  );
}
