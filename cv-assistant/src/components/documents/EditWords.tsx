"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, messageOf } from "@/lib/client";
import type { PlacedPart, Spot } from "@/lib/documents/words";
import { CloseButton, Notice, PageImage } from "./shared";

type Props = { documentId: string; versionId: string; pageCount: number; onClose: () => void; onSaved: (versionId: string, n: number) => Promise<void> };

const HIT_PX = 44;
const printedBox = (spot: Spot) => ({ left: `${spot.left * 100 - 0.5}%`, top: `${spot.top * 100 - 0.15}%`, width: `${spot.width * 100 + 1}%`, height: `${spot.height * 100 + 0.3}%` });
const hitBox = (spot: Spot) => {
  const mid = (spot.top + spot.height / 2) * 100;
  return { left: `${spot.left * 100 - 0.5}%`, width: `${spot.width * 100 + 1}%`, top: `calc(${mid}% - max(${HIT_PX / 2}px, ${spot.height * 50}%))`, height: `max(${HIT_PX}px, ${spot.height * 100}%)` };
};

/** Opens the line whose printed box is nearest the press, so a 44 px hit can overlap the next line. */
function nearestOnPage(parts: PlacedPart[], page: number, clientX: number, clientY: number, box: DOMRect) {
  const x = (clientX - box.left) / box.width;
  const y = (clientY - box.top) / box.height;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const part of parts) {
    for (const spot of part.spots) {
      if (spot.page !== page) continue;
      const inBand = x >= spot.left - 0.02 && x <= spot.left + spot.width + 0.02;
      const score = (inBand ? 0 : 1) + Math.abs(spot.top + spot.height / 2 - y);
      if (score < bestScore) { bestScore = score; best = part.id; }
    }
  }
  return best;
}

/** The finished pages with every line of wording made pressable. Changes are held here until they are printed together. */
export default function EditWords({ documentId, versionId, pageCount, onClose, onSaved }: Props) {
  const [parts, setParts] = useState<PlacedPart[] | null>(null);
  const [changed, setChanged] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const path = `/api/documents/${documentId}/versions/${versionId}/words`;
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<{ parts: PlacedPart[] }>(path, { signal: controller.signal }).then((value) => setParts(value.parts), (reason) => { if (!controller.signal.aborted) setError(messageOf(reason)); });
    return () => controller.abort();
  }, [path, attempt]);
  const count = Object.keys(changed).length;
  useEffect(() => {
    if (!count) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [count]);
  const unplaced = useMemo(() => (parts ?? []).filter((part) => !part.spots.length), [parts]);
  const open = parts?.find((part) => part.id === openId) ?? null;

  function keep(part: PlacedPart, text: string) {
    setChanged((value) => { const next = { ...value }; if (text.trim() === part.text.trim()) delete next[part.id]; else next[part.id] = text; return next; });
    setOpenId(null);
  }
  async function print() {
    setBusy(true);
    setError("");
    try {
      const made = await api<{ versionId: string; n: number }>(path, { body: { edits: Object.entries(changed).map(([id, text]) => ({ id, text })) } });
      await onSaved(made.versionId, made.n);
    } catch (reason) { setError(messageOf(reason)); setBusy(false); }
  }

  return (
    <div>
      <div className="sticky top-2 z-20 mx-auto mb-3 flex max-w-[52rem] flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-[hsl(var(--surface-1))] p-3 shadow-elevated">
        <p role="status" className="min-w-0 text-sm leading-6">{!parts && !error ? "Finding the lines…" : count ? `${count === 1 ? "1 line" : `${count} lines`} changed. Nothing is saved until you print.` : "Press a line to change it. Names, employers and dates come from Your Profile."}</p>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>{count ? "Discard" : "Done"}</Button>
          {count ? <Button disabled={busy} onClick={print}>{busy ? "Printing…" : "Print changes"}</Button> : null}
        </div>
      </div>
      {error ? <div className="mx-auto mb-3 max-w-[52rem]"><Notice tone="danger" action={<Button variant="secondary" onClick={() => { if (parts) void print(); else setAttempt((value) => value + 1); }}>Try again</Button>}>{error}</Notice></div> : null}
      {parts?.length ? (
        <div className="panel mx-auto mb-3 max-w-[52rem] p-4 text-sm">
          <p className="mb-2 font-medium">Lines you can change</p>
          <ul className="space-y-1">{parts.map((part) => <li key={part.id}><button type="button" disabled={busy} className="min-h-11 w-full text-left text-primary underline-offset-4 hover:underline" onClick={() => setOpenId(part.id)}>{part.group}: {(changed[part.id] ?? part.text).slice(0, 90)}</button></li>)}</ul>
        </div>
      ) : null}
      {unplaced.length ? (
        <div className="panel mx-auto mb-3 max-w-[52rem] p-4 text-sm">
          <p className="mb-2 font-medium">Lines not found on the page</p>
          <ul className="space-y-1">{unplaced.map((part) => <li key={part.id}><button type="button" disabled={busy} className="min-h-11 text-left text-primary underline-offset-4 hover:underline" onClick={() => setOpenId(part.id)}>{part.group}: {(changed[part.id] ?? part.text).slice(0, 90)}</button></li>)}</ul>
        </div>
      ) : null}
      <div className="space-y-5">
        {Array.from({ length: pageCount }, (_, index) => (
          <div key={index} data-edit-page={index + 1} className="relative mx-auto max-w-[52rem]">
            <PageImage documentId={documentId} versionId={versionId} page={index + 1} alt={`Page ${index + 1} of ${pageCount}`} />
            {(parts ?? []).flatMap((part) => part.spots.filter((spot) => spot.page === index + 1).map((spot) => (
              <span key={`${part.id}-${spot.page}`} className="group">
                <span aria-hidden="true" className={`pointer-events-none absolute rounded-[3px] transition-colors group-hover:bg-primary/15 ${part.id in changed ? "bg-[hsl(var(--warning)/0.25)] ring-2 ring-[hsl(var(--warning))]" : "ring-1 ring-primary/25"}`} style={printedBox(spot)} />
                <button
                  type="button" disabled={busy}
                  onClick={(event) => {
                    if (event.detail === 0) { setOpenId(part.id); return; }
                    const box = event.currentTarget.closest("[data-edit-page]")?.getBoundingClientRect();
                    setOpenId((box && nearestOnPage(parts ?? [], index + 1, event.clientX, event.clientY, box)) || part.id);
                  }}
                  aria-label={`${part.id in changed ? "Changed. " : ""}Change ${part.group}: ${(changed[part.id] ?? part.text).slice(0, 80)}`}
                  className="absolute rounded-[3px] bg-transparent outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  style={hitBox(spot)}
                />
              </span>
            )))}
          </div>
        ))}
      </div>
      {open ? <LineDialog key={open.id} part={open} text={changed[open.id] ?? open.text} onKeep={(text) => keep(open, text)} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

function LineDialog({ part, text, onKeep, onClose }: { part: PlacedPart; text: string; onKeep: (text: string) => void; onClose: () => void }) {
  const [value, setValue] = useState(text);
  const needed = part.id === "greeting" || part.id === "closing";
  const skills = part.id.startsWith("skills.");
  function submit(event: FormEvent) { event.preventDefault(); if (value.trim() || !needed) onKeep(value); }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="!max-w-xl">
        <CloseButton />
        <DialogHeader>
          <DialogTitle>Change this line</DialogTitle>
          <DialogDescription>{part.group}. It is printed exactly as you type it.{needed ? "" : skills ? " Put a comma between skills." : " Leave it empty to remove the line."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <label className="field">
            <span className="sr-only">Wording</span>
            {part.long ? <textarea autoFocus className="textarea-premium" style={{ minHeight: "9rem" }} value={value} maxLength={part.max} onChange={(event) => setValue(event.target.value)} /> : <input autoFocus className="input-premium" value={value} maxLength={part.max} onChange={(event) => setValue(event.target.value)} />}
          </label>
          <DialogFooter>
            {value !== part.text ? <button type="button" className="button-quiet sm:mr-auto" onClick={() => setValue(part.text)}>Put back the original</button> : null}
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={needed && !value.trim()}>Keep this wording</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
