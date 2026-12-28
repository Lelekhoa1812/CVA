"use client";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, messageOf } from "@/lib/client";
import type { ReaderView } from "@/lib/documents/reader";
import { CloseButton } from "./shared";

/** Shows the text application software would read, and says which sentences come out broken. */
export default function ReaderPreview({ url, twoColumns, className }: { url: string; twoColumns: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ReaderView | null>(null);
  const [error, setError] = useState("");
  async function show() {
    setOpen(true);
    setView(null);
    setError("");
    try {
      setView(await api<ReaderView>(url));
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  const broken = view ? view.jumbled.length + view.missing.length : 0;
  return (
    <>
      <button type="button" className={className} onClick={() => void show()}>Reader preview</button>
      {open ? (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
            <CloseButton />
            <DialogHeader><DialogTitle>What application software reads</DialogTitle><DialogDescription>The text of the PDF, read straight across each page. Real systems differ, so treat this as a guide.</DialogDescription></DialogHeader>
            {error ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-[hsl(var(--danger))]">
                <span>{error}</span>
                <button type="button" className="button-secondary min-h-11" onClick={() => void show()}>Try again</button>
              </div>
            ) : null}
            {!view && !error ? <p role="status" className="text-sm text-muted-foreground">Reading the PDF…</p> : null}
            {view ? (
              <div className="space-y-4 text-sm leading-6">
                <p role="status" className={broken ? "font-semibold text-[hsl(var(--warning))]" : "font-semibold text-[hsl(var(--success))]"}>{broken ? `${broken} ${broken === 1 ? "line does" : "lines do"} not read in one piece.` : "Every sentence we checked reads in one piece."}</p>
                {broken ? <p>{twoColumns ? "For application forms, download the one-column PDF instead." : "Ask for a simpler layout, then check again."}</p> : null}
                {view.jumbled.length ? <div><h3 className="font-semibold">Mixed with other text</h3><ul className="mt-1 list-disc space-y-1 pl-5">{view.jumbled.map((line, index) => <li key={index} className="break-words">{line}</li>)}</ul></div> : null}
                {view.missing.length ? <div><h3 className="font-semibold">Not found in the PDF text</h3><ul className="mt-1 list-disc space-y-1 pl-5">{view.missing.map((line, index) => <li key={index} className="break-words">{line}</li>)}</ul></div> : null}
                <div><h3 className="font-semibold">All the text, read straight across</h3><pre tabIndex={0} aria-label="Text read from the PDF" className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-border bg-muted p-3 font-mono text-xs leading-5">{view.lines.join("\n")}</pre></div>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
