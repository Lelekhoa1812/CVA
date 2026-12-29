"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import DownloadButton from "@/components/ui/DownloadButton";
import { api, messageOf } from "@/lib/client";
import type { DocumentDetail, TurnView, VersionSummary } from "@/lib/documents/types";
import Chat from "./Chat";
import EditWords from "./EditWords";
import ReaderPreview from "./ReaderPreview";
import { DeleteDialog, KIND_LABEL, Notice, PageImage, RenameDialog, pagesText, versionUrl } from "./shared";
import Versions, { CompareDialog } from "./Versions";

const POLL_MS = 1_500;
const TOOL = "inline-flex min-h-11 min-w-11 items-center justify-center font-semibold text-primary underline-offset-4 hover:underline disabled:cursor-not-allowed";

export default function DocumentWorkspace({ id }: { id: string }) {
  const router = useRouter();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [retryError, setRetryError] = useState<(() => void) | null>(null);
  const rememberRetry = (next: (() => void) | null) => setRetryError(() => next);
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState("");
  const [shownId, setShownId] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [comparing, setComparing] = useState<VersionSummary | null>(null);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const { document } = await api<{ document: DocumentDetail }>(`/api/documents/${id}`);
    if (alive.current) { setDoc(document); setLoadError(""); }
    return document;
  }, [id]);
  const open = useCallback(() => { setLoadError(""); load().catch((reason) => { if (alive.current) setLoadError(messageOf(reason)); }); }, [load]);
  useEffect(() => { alive.current = true; open(); return () => { alive.current = false; }; }, [open]);

  const active = useMemo(() => doc?.turns.find((turn) => turn.status === "running") ?? null, [doc]);
  const activeId = active?.id ?? null;
  const showTurn = useCallback((turn: TurnView) => setDoc((value) => value && { ...value, turns: value.turns.map((item) => (item.id === turn.id ? turn : item)) }), []);

  // Asking for progress also restarts the work if it stopped, so this keeps going while the page is open, more slowly in a hidden tab.
  useEffect(() => {
    if (!activeId) return;
    let timer = 0;
    let failures = 0;
    const controller = new AbortController();
    const tick = async () => {
      try {
        const { turn } = await api<{ turn: TurnView }>(`/api/documents/${id}/runs/${activeId}`, { signal: controller.signal });
        failures = 0;
        setLost(false);
        if (turn.status !== "running") {
          const document = await load();
          if (turn.versionId) setShownId(document.currentVersionId);
          return;
        }
        showTurn(turn);
      } catch {
        if (controller.signal.aborted) return;
        failures += 1;
        if (failures > 1) setLost(true);
      }
      if (!controller.signal.aborted) timer = window.setTimeout(tick, Math.min(15_000, POLL_MS * 2 ** Math.min(failures, 4)) * (document.hidden ? 4 : 1));
    };
    timer = window.setTimeout(tick, 600);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [activeId, id, load, showTurn]);

  async function send(text: string) {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    setError("");
    rememberRetry(null);
    setNotice("");
    const waiting: TurnView = { id: "sending", instruction: text, status: "running", step: "brief", message: "Sending", reply: "", versionId: null, versionN: null, createdAt: new Date().toISOString(), progress: [] };
    try {
      const { runId } = await api<{ runId: string }>(`/api/documents/${id}/messages`, { body: { instruction: text } });
      // Anything typed while this was on its way is the next message, so it stays.
      setDraft((value) => (value.trim() === text ? "" : value.startsWith(text) ? value.slice(text.length).trimStart() : value));
      setDoc((value) => value && { ...value, busy: true, turns: [...value.turns, { ...waiting, id: runId, message: "Reading your request" }] });
    } catch (reason) {
      rememberRetry(() => void send(text));
      setError(messageOf(reason));
    } finally {
      sendingNow.current = false;
      setSending(false);
    }
  }
  async function cancel() {
    if (!activeId) return;
    setCancelling(true);
    try {
      showTurn((await api<{ turn: TurnView }>(`/api/documents/${id}/runs/${activeId}/cancel`, { method: "POST" })).turn);
    } catch (reason) {
      rememberRetry(() => void cancel());
      setError(messageOf(reason));
      setCancelling(false);
      return;
    }
    try {
      await load();
      rememberRetry(null);
      setError("");
    } catch (reason) {
      const reload = () => {
        void load().then(() => { rememberRetry(null); setError(""); }, (again) => { rememberRetry(reload); setError(messageOf(again)); });
      };
      rememberRetry(reload);
      setError(messageOf(reason));
    } finally {
      setCancelling(false);
    }
  }
  async function change(work: () => Promise<string>) {
    setBusy(true);
    setError("");
    rememberRetry(null);
    setNotice("");
    try { const text = await work(); await load(); setNotice(text); } catch (reason) { rememberRetry(() => void change(work)); setError(messageOf(reason)); } finally { setBusy(false); }
  }
  const restore = (version: VersionSummary) => change(async () => {
    const made = await api<{ versionId: string; n: number }>(`/api/documents/${id}/versions/${version.id}/restore`, { method: "POST" });
    setShownId(made.versionId);
    setComparing(null);
    return `Version ${version.n} is back, saved as version ${made.n}.`;
  });
  const pin = (version: VersionSummary) => change(async () => {
    await api(`/api/documents/${id}/versions/${version.id}`, { method: "PATCH", body: { pinned: !version.pinned } });
    return version.pinned ? `Version ${version.n} is no longer pinned.` : `Version ${version.n} is pinned.`;
  });

  const versions = doc?.versions ?? [];
  const versionIds = useMemo(() => new Set((doc?.versions ?? []).map((item) => item.id)), [doc]);
  const current = versions.find((item) => item.id === doc?.currentVersionId) ?? null;
  const shown = versions.find((item) => item.id === shownId) ?? current;

  if (loadError && !doc) return <div className="page-shell space-y-4"><Notice tone="danger" action={<Button variant="secondary" onClick={open}>Try again</Button>}>{loadError}</Notice><Link href="/documents" className={buttonVariants({ variant: "secondary" })}>All documents</Link></div>;
  if (!doc) return <div role="status" className="page-shell"><span className="sr-only">Loading the document</span><div aria-hidden="true" className="grid gap-5 lg:grid-cols-[24rem_minmax(0,1fr)]"><div className="panel h-[60dvh] animate-pulse" /><div className="panel h-[80dvh] animate-pulse" /></div></div>;

  return (
    <div className="mx-auto max-w-[96rem] px-4 py-5 sm:px-6">
      <header className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Link href="/documents" className="inline-flex min-h-11 items-center text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">All documents</Link>
          <h1 className="break-words font-display text-2xl leading-tight">{doc.title}</h1>
          {doc.jobTitle || doc.company ? <p className="mt-1 text-sm leading-6 text-muted-foreground">{[doc.jobTitle, doc.company].filter(Boolean).join(", ")}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <a href="#page-preview" className="button-secondary lg:hidden" onClick={() => { const preview = document.getElementById("page-preview"); preview?.focus(); }}>See the page</a>
          <button type="button" className="button-quiet" onClick={() => setDialog("rename")}>Rename</button>
          <button type="button" className="button-quiet" onClick={() => setDialog("delete")}>Delete</button>
          {shown ? <DownloadButton href={`${versionUrl(id, shown.id)}/pdf`} className={buttonVariants({ className: "sm:ml-1" })} fallback="The PDF could not be downloaded. Try again.">Download PDF</DownloadButton> : null}
        </div>
      </header>
      <p role="status" className={notice ? "mb-4 text-sm leading-6" : "sr-only"}>{notice}</p>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(20rem,24rem)_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 lg:sticky lg:top-5 lg:h-[calc(100dvh-7.75rem)]">
          <Chat kind={doc.kind} turns={doc.turns} active={active} sending={sending} connectionLost={lost} cancelling={cancelling} error={error} draft={draft} onDraft={setDraft} onSend={send} onCancel={cancel} onShowVersion={setShownId} versionIds={versionIds} onRetry={retryError ? () => retryError() : undefined} />
        </div>
        <div className="min-w-0 space-y-4">
          {doc.profileChanged && !active ? <Notice tone="info" action={<Button variant="secondary" onClick={() => send("Use my latest profile details")}>Use the latest details</Button>}>Your profile has changed since this version was made.</Notice> : null}
          {shown && current && shown.id !== current.id ? <Notice tone="info" action={<div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setShownId(null)}>Show current</Button><Button disabled={busy || Boolean(active)} onClick={() => restore(shown)}>Restore this one</Button></div>}>You are looking at version {shown.n}. The current one is version {current.n}.</Notice> : null}
          {shown?.engine === "basic" ? <Notice>This version uses the basic layout because the page designer could not start. Ask for your styling again to get the designed version.</Notice> : null}
          {shown?.warnings.filter((text) => shown.engine !== "basic" || !/basic layout/.test(text)).map((text) => <Notice key={text}>{text}</Notice>)}
          <section id="page-preview" tabIndex={-1} aria-label="Page preview" className="scroll-mt-16 rounded-2xl bg-[hsl(var(--surface-3))] p-3 sm:p-6">
            {shown && editing === shown.id ? (
              <EditWords documentId={id} versionId={shown.id} pageCount={shown.pageCount} onClose={() => setEditing(null)} onSaved={async (versionId, n) => { await load(); setShownId(versionId); setEditing(null); setNotice(`Your wording is on the page, saved as version ${n}.`); }} />
            ) : shown ? (
              <>
                <div className="mx-auto mb-3 flex max-w-[52rem] flex-wrap items-center justify-between gap-x-4 text-sm">
                  <p className="font-medium">Version {shown.n}, {pagesText(shown.pageCount)}</p>
                  <div className="flex flex-wrap items-center gap-x-4">
                    {shown.id === doc.currentVersionId ? <button type="button" className={TOOL} disabled={busy || Boolean(active)} onClick={() => { setNotice(""); setEditing(shown.id); }}>Edit words</button> : null}
                    <DownloadButton href={`${versionUrl(id, shown.id)}/copy?as=docx`} className={TOOL} fallback="The Word file could not be downloaded. Try again.">Word</DownloadButton>
                    <DownloadButton href={`${versionUrl(id, shown.id)}/copy?as=plain`} className={TOOL} fallback="The one-column PDF could not be downloaded. Try again.">One-column PDF</DownloadButton>
                    <DownloadButton href={`${versionUrl(id, shown.id)}/pdf?view`} className={TOOL} fallback="The PDF could not be opened. Try again." open>Open the PDF<span className="sr-only"> in a new tab</span></DownloadButton>
                    <ReaderPreview url={`${versionUrl(id, shown.id)}/reader`} twoColumns={shown.columns === 2} className={TOOL} />
                  </div>
                </div>
                <div className="space-y-5">
                  {Array.from({ length: shown.pageCount }, (_, index) => <PageImage key={`${shown.id}-${index}`} documentId={id} versionId={shown.id} page={index + 1} alt={`${KIND_LABEL[doc.kind]}, page ${index + 1} of ${shown.pageCount}. Open the PDF to read the text.`} className="mx-auto max-w-[52rem]" />)}
                </div>
              </>
            ) : (
              <div className="mx-auto flex aspect-[210/297] max-h-[70dvh] max-w-[52rem] items-center justify-center rounded-[3px] border border-dashed border-[hsl(var(--field-border))] p-6 text-center text-sm leading-6 text-muted-foreground">
                <p>{active ? "Your page will appear here. The first version takes two to five minutes." : "There is no finished page yet. Send a message to try again."}</p>
              </div>
            )}
          </section>
          {shown?.omitted?.length ? (
            <section className="panel space-y-2 p-4">
              <h2 className="text-sm font-semibold">Left out of this version</h2>
              <ul className="space-y-2 text-sm leading-6">
                {shown.omitted.map((item, index) => (
                  <li key={`${item.reason}-${item.what}-${index}`}>
                    <span className="break-words">{item.what}</span>
                    <span className="text-muted-foreground"> — {item.reason === "space" ? "to fit the page" : item.reason === "asked" ? "you asked to leave it out" : "less relevant to this job"}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {versions.length ? <Versions versions={versions} currentId={doc.currentVersionId} shownId={shown?.id ?? null} busy={busy || Boolean(active)} onShow={(value) => { setShownId(value); if (window.matchMedia("(max-width: 1023px)").matches) document.getElementById("page-preview")?.scrollIntoView({ block: "start" }); else window.scrollTo({ top: 0 }); }} onRestore={restore} onPin={pin} onCompare={setComparing} /> : null}
        </div>
      </div>
      {comparing && current ? <CompareDialog documentId={id} from={comparing} to={current} busy={busy || Boolean(active)} onClose={() => setComparing(null)} onRestore={() => restore(comparing)} /> : null}
      {dialog === "rename" ? <RenameDialog title={doc.title} onClose={() => setDialog(null)} onSave={async (title) => { await api(`/api/documents/${id}`, { method: "PATCH", body: { title } }); setDoc({ ...doc, title }); }} /> : null}
      {dialog === "delete" ? <DeleteDialog title={doc.title} onClose={() => setDialog(null)} onDelete={async () => { await api(`/api/documents/${id}`, { method: "DELETE" }); router.push("/documents"); }} /> : null}
    </div>
  );
}
