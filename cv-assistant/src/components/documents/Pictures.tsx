"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildApiUrl } from "@/lib/api";
import { apiErrorText } from "@/lib/api-error";
import { messageOf } from "@/lib/client";
import { CloseButton } from "./shared";

/** Turns a picture the right way up and makes it small enough to send. The browser can open more kinds of file than the server accepts. */
async function shrink(file: File, side: number): Promise<Blob> {
  let picture: ImageBitmap;
  try { picture = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("That picture could not be opened. Try a JPEG or PNG."); }
  const scale = Math.min(1, side / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("That picture could not be opened."))), "image/jpeg", 0.9));
}
async function upload<T>(path: string, method: string, body?: Blob, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try { response = await fetch(buildApiUrl(path), { method, signal, ...(body ? { body, headers: { "Content-Type": body.type || "application/octet-stream" } } : {}) }); } catch (error) { if (signal?.aborted) throw error; throw new Error("Could not reach the server. Check your connection and try again."); }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(apiErrorText(data?.error, "Something went wrong. Please try again."));
  return data as T;
}

function FileButton({ label, accept, disabled, onFile }: { label: string; accept: string; disabled?: boolean; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-label={label} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onFile(file); }} />
      <Button disabled={disabled} onClick={() => input.current?.click()}>{label}</Button>
    </>
  );
}

const PHOTO_WISH = "Put my photo in a circle near my name";
/** Uploading only stores the photo. It goes on a page when a message asks for it. */
export function PhotoDialog({ onClose, onUse }: { onClose: () => void; onUse: (text: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "none" | "ready">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const retryChange = useRef<(() => Promise<unknown>) | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let made: string | null = null;
    fetch(buildApiUrl("/api/documents/photo"), { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (response.status === 204) { setState("none"); return; }
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(apiErrorText(data?.error, "Your photo could not be loaded. Please try again."));
      }
      made = URL.createObjectURL(await response.blob());
      if (controller.signal.aborted) { URL.revokeObjectURL(made); return; }
      setUrl(made);
      setState("ready");
    }).catch((reason) => { if (!controller.signal.aborted) { setError(messageOf(reason)); setState("none"); } });
    return () => { controller.abort(); if (made) URL.revokeObjectURL(made); };
  }, [version]);
  async function change(work: () => Promise<unknown>) {
    retryChange.current = work;
    setBusy(true);
    setError("");
    try { await work(); retryChange.current = null; setState("loading"); setUrl(null); setVersion((value) => value + 1); } catch (reason) { setError(messageOf(reason)); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="!max-w-lg">
        <CloseButton />
        <DialogHeader><DialogTitle>Your photo</DialogTitle><DialogDescription>It goes on a page only when you ask for it. Many Australian employers prefer a resume without one.</DialogDescription></DialogHeader>
        <div className="flex items-center gap-5">
          <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-[hsl(var(--surface-3))] text-center text-xs text-muted-foreground">
            {url ? (
              // A private picture held in memory, so there is nothing for the image optimiser to fetch.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="Your photo" width={112} height={112} className="h-full w-full object-cover object-[50%_22%]" />
            ) : state === "loading" ? "Loading…" : error ? "Could not load" : "No photo"}
          </div>
          <p className="text-sm leading-6 text-muted-foreground">It is stored in your account and printed on your own pages. It is not sent to an AI on its own, but the AI that checks a finished page sees the page with the photo on it.</p>
        </div>
        {error ? (
          <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm leading-6 text-[hsl(var(--danger))]">
            <span>{error}</span>
            <button type="button" className="button-secondary min-h-11" disabled={busy} onClick={() => { const work = retryChange.current; if (work) void change(work); else { setError(""); setState("loading"); setVersion((value) => value + 1); } }}>Try again</button>
          </div>
        ) : null}
        <DialogFooter>
          {state === "ready" ? <button type="button" className="button-quiet sm:mr-auto" disabled={busy} onClick={() => change(() => upload("/api/documents/photo", "DELETE"))}>Delete photo</button> : null}
          <FileButton label={busy ? "Saving…" : state === "ready" ? "Change photo" : "Choose a photo"} accept="image/*" disabled={busy || state === "loading"} onFile={(file) => change(async () => upload("/api/documents/photo", "PUT", await shrink(file, 1_200)))} />
          {state === "ready" ? <Button disabled={busy} onClick={() => { onUse(PHOTO_WISH); onClose(); }}>Use it on the page</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Reads the look of a picture into words the person can change before anything is made. */
export function StyleDialog({ onClose, onUse }: { onClose: () => void; onUse: (text: string) => void }) {
  const [look, setLook] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  async function read(file: File) {
    setBusy(true);
    setError("");
    setName(file.name);
    stop.current = new AbortController();
    try {
      const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      if (pdf && file.size > 4_000_000) throw new Error("That PDF is over 4 MB. Try a picture of the page instead.");
      setLook((await upload<{ look: string }>("/api/documents/look", "POST", pdf ? file : await shrink(file, 1_600), stop.current.signal)).look);
    } catch (reason) { if (!stop.current.signal.aborted) setError(messageOf(reason)); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="!max-w-xl">
        <CloseButton />
        <DialogHeader><DialogTitle>Copy a style</DialogTitle><DialogDescription>Choose a PDF or picture of a page you like. Its layout and colours are described in words, and your own details go on the page.</DialogDescription></DialogHeader>
        {look ? (
          <label className="field"><span>The look, in words. Change anything you like.</span><textarea className="textarea-premium" style={{ minHeight: "12rem" }} value={look} maxLength={2_000} onChange={(event) => setLook(event.target.value)} /></label>
        ) : <p role="status" className="text-sm leading-6 text-muted-foreground">{busy ? `Looking at ${name}. This can take up to a minute.` : "The picture is sent to the AI services this app uses and is not kept by the app. Avoid pages with someone else’s private details."}</p>}
        {error ? <p role="alert" className="mt-3 text-sm leading-6 text-[hsl(var(--danger))]">{error} Choose the file again to retry.</p> : null}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {look ? <Button disabled={!look.trim()} onClick={() => { onUse(look.trim()); onClose(); }}>Use this style</Button> : <FileButton label={busy ? "Reading…" : "Choose a file"} accept="application/pdf,image/*" disabled={busy} onFile={read} />}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The two buttons, wherever a request is typed. */
export function PictureTools({ onPhoto, onStyle }: { onPhoto: (text: string) => void; onStyle: (text: string) => void }) {
  const [open, setOpen] = useState<"photo" | "style" | null>(null);
  return (
    <div className="flex flex-wrap gap-x-4">
      <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => setOpen("style")}>Copy a style</button>
      <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => setOpen("photo")}>Photo</button>
      {open === "photo" ? <PhotoDialog onClose={() => setOpen(null)} onUse={onPhoto} /> : null}
      {open === "style" ? <StyleDialog onClose={() => setOpen(null)} onUse={onStyle} /> : null}
    </div>
  );
}
