"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApi } from "@/lib/client";
import type { VersionSummary } from "@/lib/documents/types";
import { CloseButton, Notice, PageImage, pagesText, whenText } from "./shared";

type Props = {
  versions: VersionSummary[]; currentId: string | null; shownId: string | null; busy: boolean;
  onShow: (id: string) => void; onRestore: (version: VersionSummary) => void; onPin: (version: VersionSummary) => void; onCompare: (version: VersionSummary) => void;
};

export default function Versions({ versions, currentId, shownId, busy, onShow, onRestore, onPin, onCompare }: Props) {
  return (
    <section aria-labelledby="versions-title" className="panel p-4">
      <h2 id="versions-title" className="text-base font-semibold">Versions</h2>
      <p className="mt-0.5 text-sm leading-6 text-muted-foreground">The last 30 are kept. Pin one to keep it for good.</p>
      <ol className="mt-3 divide-y divide-border">
        {versions.map((version) => {
          const current = version.id === currentId;
          return (
            <li key={version.id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <button type="button" onClick={() => onShow(version.id)} aria-pressed={version.id === shownId} className={`-mx-2 min-h-11 min-w-0 flex-1 basis-56 rounded-xl px-2 py-1.5 text-left hover:bg-muted ${version.id === shownId ? "bg-[hsl(var(--surface-2))]" : ""}`}>
                  <span className="block break-words text-sm font-semibold leading-5">Version {version.n}{current ? " (current)" : ""}{version.pinned ? ", pinned" : ""}</span>
                  <span className="block break-words text-sm leading-5 text-muted-foreground">{version.note}. {pagesText(version.pageCount)}, {whenText(version.createdAt)}</span>
                </button>
                <div className="flex">
                  {current ? null : <button type="button" className="button-quiet" onClick={() => onCompare(version)} aria-label={`Compare version ${version.n} with the current version`}>Compare</button>}
                  {current ? null : <button type="button" className="button-quiet" disabled={busy} onClick={() => onRestore(version)} aria-label={`Restore version ${version.n}`}>Restore</button>}
                  <button type="button" className="button-quiet" aria-pressed={version.pinned} aria-label={`Pin version ${version.n}`} onClick={() => onPin(version)}>{version.pinned ? "Unpin" : "Pin"}</button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function CompareDialog({ documentId, from, to, busy, onClose, onRestore }: { documentId: string; from: VersionSummary; to: VersionSummary; busy: boolean; onClose: () => void; onRestore: () => void }) {
  const { data, error, reload, loading } = useApi<{ comparison: { changes: string[]; removed: string[]; added: string[] } }>(`/api/documents/${documentId}/versions?from=${from.id}&to=${to.id}`);
  const [page, setPage] = useState(1);
  const pages = Math.max(from.pageCount, to.pageCount);
  const comparison = data?.comparison;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <CloseButton />
        <DialogHeader><DialogTitle>Version {from.n} and version {to.n}</DialogTitle><DialogDescription>What changed between then and now.</DialogDescription></DialogHeader>
        {loading ? <p role="status" className="text-sm text-muted-foreground">Comparing…</p> : null}
        {error ? <Notice tone="danger" action={<Button variant="secondary" onClick={reload}>Try again</Button>}>{error}</Notice> : null}
        {comparison ? (
          <div className="space-y-4 text-sm leading-6">
            {comparison.changes.length ? <ul className="list-disc space-y-1 pl-5">{comparison.changes.map((text) => <li key={text}>{text}</li>)}</ul> : <p>These two versions are the same.</p>}
            {comparison.removed.length || comparison.added.length ? (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Show the wording</summary>
                <div className="grid gap-5 sm:grid-cols-2">
                  {([[`Only in version ${from.n}`, comparison.removed], [`Only in version ${to.n}`, comparison.added]] as const).map(([label, lines]) => (
                    <div key={label}><h3 className="font-semibold">{label}</h3>{lines.length ? <ul className="mt-1 list-disc space-y-1.5 pl-5">{lines.map((text) => <li key={text} className="break-words">{text}</li>)}</ul> : <p className="text-muted-foreground">Nothing</p>}</div>
                  ))}
                </div>
              </details>
            ) : null}
          </div>
        ) : null}
        {pages > 1 ? (
          <div className="mt-4 flex items-center gap-3 text-sm">
            <button type="button" className="button-secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</button>
            <span role="status">Page {page} of {pages}</span>
            <button type="button" className="button-secondary" disabled={page === pages} onClick={() => setPage(page + 1)}>Next page</button>
          </div>
        ) : null}
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          {[from, to].map((version) => (
            <figure key={version.id} className="min-w-0">
              <figcaption className="mb-2 text-sm font-semibold">Version {version.n}{version.id === to.id ? " (current)" : ""}</figcaption>
              {page <= version.pageCount ? <PageImage key={page} documentId={documentId} versionId={version.id} page={page} alt={`Version ${version.n}, page ${page}`} /> : <p className="text-sm text-muted-foreground">This version has no page {page}.</p>}
            </figure>
          ))}
        </div>
        <div className="mt-5 flex justify-end"><Button disabled={busy} onClick={onRestore}>Restore version {from.n}</Button></div>
      </DialogContent>
    </Dialog>
  );
}
