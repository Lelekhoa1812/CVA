"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Icon from "@/components/app/Icon";
import { Button } from "@/components/ui/button";
import { PictureTools } from "./Pictures";
import { LIMITS, type DocumentKind, type TurnView } from "@/lib/documents/types";

const SUGGESTIONS: Record<DocumentKind, string[]> = {
  resume: ["Make it one page", "Navy sidebar with my skills and contact details", "Put my jobs on a timeline", "Lay it out like a magazine page", "Projects before experience", "One column, for applying online", "More white space", "Shorten the older jobs"],
  letter: ["Make it shorter", "Match my resume", "Put my initials in a square at the top", "Warmer opening", "Set it in Garamond", "A plain, modern look", "Lead with my latest job"],
};

type Props = {
  kind: DocumentKind; turns: TurnView[]; active: TurnView | null; sending: boolean; connectionLost: boolean; cancelling: boolean; error: string; draft: string;
  onDraft: (text: string) => void; onSend: (text: string) => void; onCancel: () => void; onShowVersion: (versionId: string) => void; versionIds: Set<string>; onRetry?: () => void;
};

export default function Chat({ kind, turns, active, sending, connectionLost, cancelling, error, draft, onDraft, onSend, onCancel, onShowVersion, versionIds, onRetry }: Props) {
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [announce, setAnnounce] = useState("");
  const last = turns[turns.length - 1];
  const mark = `${turns.length}|${last?.status}|${last?.progress.length}`;
  useEffect(() => { const node = log.current; if (node) node.scrollTop = node.scrollHeight; }, [mark]);
  const spoken = active ? active.message : last?.reply ?? "";
  useEffect(() => { setAnnounce(spoken); }, [spoken]);

  const add = (text: string) => onDraft(draft.trim() ? `${draft.trim().replace(/[.,]$/, "")}. ${text}` : text);
  function send(event?: FormEvent) {
    event?.preventDefault();
    if (!active && !sending && draft.trim()) onSend(draft.trim());
  }
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); }
  }

  return (
    <section aria-label="Chat" className="panel flex min-h-0 flex-col overflow-hidden lg:h-full">
      <p role="status" className="sr-only">{announce}</p>
      <div ref={log} tabIndex={0} aria-label="Messages" className="max-h-[55dvh] min-h-[12rem] flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 lg:max-h-none">
        {turns.map((turn) => (
          <article key={turn.id} className="space-y-3">
            <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-[hsl(var(--surface-2))] px-4 py-2.5 text-sm leading-6"><span className="sr-only">You: </span>{turn.instruction}</p>
            {turn.status === "running" ? <Working turn={turn} connectionLost={connectionLost} cancelling={cancelling} onCancel={onCancel} /> : (
              <div className="max-w-[94%] text-sm leading-6">
                <p className="whitespace-pre-wrap break-words"><span className="sr-only">CV Assistant: </span>{turn.reply}</p>
                {turn.versionId && versionIds.has(turn.versionId) ? <button type="button" onClick={() => onShowVersion(turn.versionId!)} className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline">Show version {turn.versionN}</button> : null}
                {turn.status === "failed" ? <button type="button" onClick={() => { onDraft(turn.instruction); input.current?.focus(); }} className="mt-1 inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">Edit and send again</button> : null}
              </div>
            )}
          </article>
        ))}
      </div>
      <form onSubmit={send} className="border-t border-border p-3">
        <div role="group" aria-label="Suggestions" className="-mx-3 mb-2 flex gap-2 overflow-x-auto py-1 pl-3 pr-3">
          {SUGGESTIONS[kind].map((text) => (
            <button key={text} type="button" className="min-h-11 shrink-0 rounded-xl border border-border px-4 text-sm text-muted-foreground hover:border-[hsl(var(--primary))] hover:text-foreground" onClick={() => { onDraft(draft.trim() ? `${draft.trim().replace(/[.,]$/, "")}, ${text[0].toLowerCase()}${text.slice(1)}` : text); input.current?.focus(); }}>{text}</button>
          ))}
        </div>
        {error ? (
          <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 text-sm leading-6 text-[hsl(var(--danger))]">
            <span>{error}</span>
            {onRetry ? <button type="button" className="button-secondary min-h-11" onClick={onRetry}>Try again</button> : null}
          </div>
        ) : null}
        {sending ? <p role="status" className="mb-2 px-1 text-sm leading-6 text-muted-foreground">Sending…</p> : null}
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">What would you like to change?</span>
            <textarea ref={input} rows={2} value={draft} maxLength={LIMITS.instructionChars} onChange={(event) => onDraft(event.target.value)} onKeyDown={keyDown} placeholder="What would you like to change?" className="textarea-premium resize-none" style={{ minHeight: "4.25rem" }} />
          </label>
          <Button type="submit" size="icon" aria-label="Send" disabled={Boolean(active) || sending || !draft.trim()}><Icon name="send" /></Button>
        </div>
      </form>
      <div className="-mt-2 px-4 pb-1"><PictureTools onPhoto={add} onStyle={add} /></div>
    </section>
  );
}

function Working({ turn, connectionLost, cancelling, onCancel }: { turn: TurnView; connectionLost: boolean; cancelling: boolean; onCancel: () => void }) {
  return (
    <div className="surface-subtle rounded-2xl p-4 text-sm leading-6">
      <ol className="space-y-1.5">
        {turn.progress.map((item, index) => <li key={index} className="flex items-start gap-2.5 text-muted-foreground"><Icon name="check" className="mt-1 h-4 w-4 text-[hsl(var(--success))]" />{item.text}</li>)}
        <li className="flex items-start gap-2.5 font-medium"><span aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[hsl(var(--primary))] border-t-transparent motion-reduce:animate-none" />{turn.message || "Starting"}…</li>
      </ol>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-muted-foreground">{connectionLost ? "Connection lost. Trying again." : "You can leave this page. It carries on without you."}</p>
        {turn.step === "publish" ? null : <button type="button" className="button-secondary" disabled={cancelling} onClick={onCancel}>{cancelling ? "Cancelling…" : "Cancel"}</button>}
      </div>
    </div>
  );
}
