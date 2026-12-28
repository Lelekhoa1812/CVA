"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Problem } from "@/components/jobs/shared";
import { api, messageOf } from "@/lib/client";
import type { DocumentKind } from "@/lib/documents/types";
import { PictureTools } from "./Pictures";
import { CloseButton, KIND_LABEL } from "./shared";

export type Start = { kind: DocumentKind; jobTitle: string; company: string; leadId: string };
const EXAMPLE: Record<DocumentKind, string> = {
  resume: "One page. A full-height navy sidebar on the left with my contact details and skills in white, and my jobs on a timeline.",
  letter: "Short and direct. Lead with my most recent job. My initials in a dark green square at the top, and wide margins.",
};

export default function CreateDocument({ start, onClose }: { start: Start; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState(start.kind);
  const [instruction, setInstruction] = useState("");
  const [jobTitle, setJobTitle] = useState(start.jobTitle);
  const [company, setCompany] = useState(start.company);
  const [jobText, setJobText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const add = (text: string) => setInstruction((value) => (value.trim() ? `${value.trim().replace(/[.,]$/, "")}. ${text}` : text).slice(0, 4000));
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    const optional = { instruction, jobTitle, company, jobText, leadId: start.leadId };
    try {
      const { id } = await api<{ id: string }>("/api/documents", { body: { kind, ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value.trim())) } });
      router.push(`/documents/${id}`);
    } catch (reason) {
      setError(messageOf(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="!max-w-2xl">
        <CloseButton />
        <DialogHeader>
          <DialogTitle>New document</DialogTitle>
          <DialogDescription>It is written from your profile. You can change anything afterwards by asking.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">What do you need?</legend>
            <div className="grid grid-cols-2 gap-3">
              {(["resume", "letter"] as const).map((item) => (
                <label key={item} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 text-sm font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[hsl(var(--ring))] ${kind === item ? "border-primary bg-[hsl(var(--surface-2))]" : "border-[hsl(var(--field-border))]"}`}>
                  <input type="radio" name="kind" value={item} checked={kind === item} onChange={() => setKind(item)} className="h-4 w-4" />
                  {KIND_LABEL[item]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="field">
            <span>How should it look and read? (optional)</span>
            <textarea className="textarea-premium" style={{ minHeight: "6rem" }} value={instruction} maxLength={4000} onChange={(event) => setInstruction(event.target.value)} placeholder={`For example: ${EXAMPLE[kind]}`} />
          </label>
          <div className="!mt-1"><PictureTools onPhoto={add} onStyle={add} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field"><span>Job title (optional)</span><input className="input-premium" value={jobTitle} maxLength={200} onChange={(event) => setJobTitle(event.target.value)} /></label>
            <label className="field"><span>Employer (optional)</span><input className="input-premium" value={company} maxLength={200} onChange={(event) => setCompany(event.target.value)} /></label>
          </div>
          {start.leadId ? (
            <p className="text-sm leading-6 text-muted-foreground">The advertisement saved with this job will be used.</p>
          ) : (
            <label className="field">
              <span>Job advertisement (optional)</span>
              <textarea className="textarea-premium" style={{ minHeight: "7rem" }} value={jobText} maxLength={20000} onChange={(event) => setJobText(event.target.value)} aria-describedby="advert-hint" />
              <span id="advert-hint" className="block text-xs leading-5 text-muted-foreground">Paste it here to have the wording match the job.</span>
            </label>
          )}
          {error ? <Problem message={error} onRetry={() => void submit()} /> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Starting…" : `Create ${KIND_LABEL[kind].toLowerCase()}`}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
