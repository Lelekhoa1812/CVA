"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Icon from "@/components/app/Icon";
import { Button } from "@/components/ui/button";
import ModuleShell from "@/components/ui/ModuleShell";
import { api, messageOf, useApi } from "@/lib/client";
import type { DocumentSummary } from "@/lib/documents/types";
import CreateDocument, { type Start } from "./CreateDocument";
import { DeleteDialog, KIND_LABEL, Notice, PageImage, RenameDialog, pagesText, whenText } from "./shared";

const EMPTY: Start = { kind: "resume", jobTitle: "", company: "", leadId: "" };

export default function DocumentLibrary({ start }: { start: Start | null }) {
  const router = useRouter();
  const { data, setData, error, reload, loading } = useApi<{ documents: DocumentSummary[] }>("/api/documents");
  const [creating, setCreating] = useState<Start | null>(start);
  const [renaming, setRenaming] = useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = useState<DocumentSummary | null>(null);
  const [problem, setProblem] = useState("");
  const [retryCopy, setRetryCopy] = useState<(() => void) | null>(null);
  const [copying, setCopying] = useState("");
  const documents = data?.documents ?? [];

  function closeForm() {
    setCreating(null);
    if (start) router.replace("/documents", { scroll: false });
  }
  async function duplicate(item: DocumentSummary) {
    setProblem("");
    setRetryCopy(null);
    setCopying(item.id);
    try {
      const { id } = await api<{ id: string }>(`/api/documents/${item.id}/duplicate`, { method: "POST" });
      router.push(`/documents/${id}`);
    } catch (reason) {
      setProblem(messageOf(reason));
      setCopying("");
      setRetryCopy(() => () => void duplicate(item));
    }
  }

  return (
    <ModuleShell title="Documents" description="Resumes and cover letters made from your profile. Ask for changes in your own words, and go back to an earlier version when you like." actions={<Button onClick={() => setCreating(EMPTY)}><Icon name="plus" className="h-4 w-4" /> New document</Button>}>
      {problem ? <Notice tone="danger" action={retryCopy ? <Button variant="secondary" onClick={() => retryCopy()}>Try again</Button> : undefined}>{problem}</Notice> : null}
      {error ? <Notice tone="danger" action={<Button variant="secondary" onClick={reload}>Try again</Button>}>{error}</Notice> : null}
      {loading ? (
        <div role="status">
          <p className="mb-3 text-sm text-muted-foreground">Loading your documents…</p>
          <div aria-hidden="true" className="grid gap-4 sm:[grid-template-columns:repeat(auto-fill,minmax(23rem,1fr))]">{[0, 1, 2].map((item) => <div key={item} className="panel h-44 animate-pulse" />)}</div>
        </div>
      ) : null}
      {data && !documents.length ? (
        <section className="panel flex flex-col items-start gap-4 p-6 sm:p-8">
          <div>
            <h2 className="text-lg font-semibold">No documents yet</h2>
            <p className="mt-1 max-w-[60ch] text-sm leading-6 text-muted-foreground">Start with a resume. It takes two to five minutes, and you can then ask for a different font, order, length or wording.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => setCreating(EMPTY)}>Create a resume</Button>
            <Button variant="secondary" onClick={() => setCreating({ ...EMPTY, kind: "letter" })}>Create a cover letter</Button>
          </div>
        </section>
      ) : null}
      {documents.length ? (
        <ul className="grid gap-4 sm:[grid-template-columns:repeat(auto-fill,minmax(23rem,1fr))]">
          {documents.map((item) => (
            <li key={item.id} className="panel relative flex min-w-0 gap-4 p-4 focus-within:border-[hsl(var(--primary)/0.5)] hover:border-[hsl(var(--primary)/0.5)]">
              <div aria-hidden="true" className="w-24 shrink-0">
                {item.currentVersionId ? <PageImage documentId={item.id} versionId={item.currentVersionId} page={1} alt="" /> : <div className="flex aspect-[210/297] items-center justify-center rounded-md border border-dashed border-border text-muted-foreground"><Icon name={item.kind === "letter" ? "letter" : "resume"} /></div>}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <h2 className="break-words text-base font-semibold leading-6">
                  <Link href={`/documents/${item.id}`} className="after:absolute after:inset-0 after:rounded-2xl after:content-['']">{item.title}</Link>
                </h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  {KIND_LABEL[item.kind]}{item.currentVersionId ? `, ${pagesText(item.pageCount)}` : ""}
                  {item.jobTitle || item.company ? <><br />{[item.jobTitle, item.company].filter(Boolean).join(", ")}</> : null}
                  <br />{item.busy ? "Being worked on now" : item.currentVersionId ? whenText(item.updatedAt) : "Not finished"}
                </p>
                <div className="relative z-10 -ml-2 mt-auto flex flex-wrap [&>button]:px-2">
                  <button type="button" className="button-quiet" onClick={() => setRenaming(item)} aria-label={`Rename ${item.title}`}>Rename</button>
                  {item.currentVersionId ? <button type="button" className="button-quiet" disabled={copying === item.id} onClick={() => duplicate(item)} aria-label={`Duplicate ${item.title}`}>{copying === item.id ? "Copying…" : "Duplicate"}</button> : null}
                  <button type="button" className="button-quiet" onClick={() => setDeleting(item)} aria-label={`Delete ${item.title}`}>Delete</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {creating ? <CreateDocument start={creating} onClose={closeForm} /> : null}
      {renaming ? (
        <RenameDialog title={renaming.title} onClose={() => setRenaming(null)} onSave={async (title) => {
          await api(`/api/documents/${renaming.id}`, { method: "PATCH", body: { title } });
          setData({ documents: documents.map((item) => (item.id === renaming.id ? { ...item, title } : item)) });
        }} />
      ) : null}
      {deleting ? (
        <DeleteDialog title={deleting.title} onClose={() => setDeleting(null)} onDelete={async () => {
          await api(`/api/documents/${deleting.id}`, { method: "DELETE" });
          setData({ documents: documents.filter((item) => item.id !== deleting.id) });
          setDeleting(null);
        }} />
      ) : null}
    </ModuleShell>
  );
}
