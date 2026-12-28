"use client";
import { useState, type ReactNode } from "react";
import type { TrackedJob } from "@/components/jobs/shared";
import { Problem } from "@/components/jobs/shared";
import { useApi } from "@/lib/client";
import type { DocumentKind, DocumentSummary } from "@/lib/documents/types";

type Choice = { documentId: string } | { name: string } | null;

function One({ kind, label, current, documents, disabled, onChoose }: { kind: DocumentKind; label: string; current?: { name: string } | null; documents: DocumentSummary[]; disabled: boolean; onChoose: (choice: Choice) => void }) {
  const [typing, setTyping] = useState(false);
  const [name, setName] = useState("");
  const mine = documents.filter((item) => item.kind === kind && item.currentVersionId);
  if (typing) return (
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (name.trim()) { onChoose({ name: name.trim() }); setTyping(false); } }}>
      <label className="field"><span>{label}: file or version name</span><input autoFocus maxLength={200} className="input-premium" value={name} onChange={(event) => setName(event.target.value)} /></label>
      <div className="flex gap-2"><button className="button-primary" disabled={disabled || !name.trim()}>Save</button><button type="button" className="button-secondary" onClick={() => setTyping(false)}>Cancel</button></div>
    </form>
  );
  return (
    <label className="field">
      <span>{label}</span>
      <select className="input-premium" disabled={disabled} value={current ? "current" : ""} onChange={(event) => { const value = event.target.value; if (value === "other") { setName(""); setTyping(true); } else if (value !== "current") onChoose(value ? { documentId: value } : null); }}>
        <option value="">Not recorded</option>
        {current ? <option value="current">{current.name}</option> : null}
        {mine.map((item) => <option key={item.id} value={item.id}>Use now: {item.title}{item.versionN ? `, version ${item.versionN}` : ""}</option>)}
        <option value="other">A file from somewhere else…</option>
      </select>
    </label>
  );
}

/** Which resume and letter went to this employer, so replies can be traced to them later. */
export default function SentDocuments({ job, disabled, onSave, note }: { job: TrackedJob; disabled: boolean; onSave: (body: { sentResume?: Choice; sentLetter?: Choice }) => void; note: ReactNode }) {
  const { data, error, reload, loading } = useApi<{ documents: DocumentSummary[] }>("/api/documents");
  const documents = data?.documents || [];
  return (
    <section className="panel space-y-3 p-4">
      <h2 className="text-sm font-semibold">What you sent</h2>
      {loading ? <p role="status" className="text-sm text-muted-foreground">Loading your documents</p> : null}
      <One kind="resume" label="Resume" current={job.track?.resume} documents={documents} disabled={disabled || loading} onChoose={(sentResume) => onSave({ sentResume })} />
      <One kind="letter" label="Cover letter" current={job.track?.letter} documents={documents} disabled={disabled || loading} onChoose={(sentLetter) => onSave({ sentLetter })} />
      {error ? <Problem message={error} onRetry={reload} /> : null}
      {note}
    </section>
  );
}
