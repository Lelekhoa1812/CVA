"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Icon from "@/components/app/Icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildApiUrl } from "@/lib/api";
import { messageOf } from "@/lib/client";
import type { DocumentKind } from "@/lib/documents/types";

export const KIND_LABEL: Record<DocumentKind, string> = { resume: "Resume", letter: "Cover letter" };
export const versionUrl = (documentId: string, versionId: string) => buildApiUrl(`/api/documents/${documentId}/versions/${versionId}`);
export const pagesText = (count: number) => (count === 1 ? "1 page" : `${count} pages`);

export function whenText(value: string): string {
  const date = new Date(value);
  const today = new Date();
  const time = date.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`;
  return `${date.toLocaleDateString("en-AU", { day: "numeric", month: "short", ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) })}, ${time}`;
}

export function Notice({ tone = "warning", children, action }: { tone?: "warning" | "danger" | "info"; children: ReactNode; action?: ReactNode }) {
  const bar = { warning: "bg-[hsl(var(--warning))]", danger: "bg-[hsl(var(--danger))]", info: "bg-[hsl(var(--info))]" }[tone];
  return (
    <div role={tone === "danger" ? "alert" : undefined} className="panel flex flex-col gap-3 p-4 text-sm leading-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 gap-3">
        <span aria-hidden="true" className={`mt-2 h-2 w-2 shrink-0 rounded-full ${bar}`} />
        <div className="min-w-0 break-words">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** A picture of one page. The PDF itself is one link away for anyone who needs the text. */
export function PageImage({ documentId, versionId, page, alt, className = "" }: { documentId: string; versionId: string; page: number; alt: string; className?: string }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  return (
    <div className={`relative overflow-hidden rounded-[3px] bg-white shadow-elevated ring-1 ring-black/10 ${state === "ready" ? "" : "aspect-[210/297]"} ${className}`}>
      {state === "loading" ? <div aria-hidden="true" className="absolute inset-0 animate-pulse bg-neutral-200" /> : null}
      {state === "failed" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm text-neutral-800">
          <p>This page did not load.</p>
          <button type="button" className="min-h-11 rounded-xl border border-neutral-500 px-4 font-semibold" onClick={() => { setAttempt((value) => value + 1); setState("loading"); }}>Try again</button>
        </div>
      ) : (
        // The picture is private and comes from our own API, so the shared image optimiser must not cache it.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={attempt} src={`${versionUrl(documentId, versionId)}/pages/${page}${attempt ? `?try=${attempt}` : ""}`} alt={alt} width={1240} height={1754} loading="lazy" decoding="async" ref={(node) => { if (node?.complete && node.naturalWidth && state === "loading") setState("ready"); }} onLoad={() => setState("ready")} onError={() => setState("failed")} className="block h-auto w-full" />
      )}
    </div>
  );
}

export function CloseButton() {
  return <DialogClose aria-label="Close"><Icon name="close" /></DialogClose>;
}

export function RenameDialog({ title, onClose, onSave }: { title: string; onClose: () => void; onSave: (title: string) => Promise<void> }) {
  const [value, setValue] = useState(title);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim()) { setError("Enter a name."); return; }
    setBusy(true);
    try { await onSave(value.trim()); onClose(); } catch (reason) { setError(messageOf(reason)); setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="!max-w-md">
        <CloseButton />
        <DialogHeader><DialogTitle>Rename</DialogTitle><DialogDescription>This name is only for you. It does not appear on the page.</DialogDescription></DialogHeader>
        <form onSubmit={submit}>
          <label className="field"><span>Name</span><input className="input-premium" value={value} maxLength={120} onChange={(event) => setValue(event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "rename-error" : undefined} /></label>
          {error ? <p id="rename-error" role="alert" className="mt-2 text-sm text-[hsl(var(--danger))]">{error}</p> : null}
          <DialogFooter><Button variant="secondary" onClick={onClose}>Cancel</Button>{error ? <Button type="submit" variant="secondary" disabled={busy}>Try again</Button> : null}<Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDialog({ title, onClose, onDelete }: { title: string; onClose: () => void; onDelete: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try { await onDelete(); } catch (reason) { setError(messageOf(reason)); setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="!max-w-md">
        <CloseButton />
        <DialogHeader><DialogTitle>Delete this document?</DialogTitle><DialogDescription>“{title}” and all its versions will be deleted. This cannot be undone.</DialogDescription></DialogHeader>
        {error ? <p role="alert" className="text-sm text-[hsl(var(--danger))]">{error}</p> : null}
        <DialogFooter><Button variant="secondary" onClick={onClose}>Keep it</Button>{error ? <button type="button" className="button-secondary" disabled={busy} onClick={run}>Try again</button> : null}<button type="button" className="button-danger" disabled={busy} onClick={run}>{busy ? "Deleting…" : "Delete"}</button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
