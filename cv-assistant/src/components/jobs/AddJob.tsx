"use client";
import { useId, useState, type FormEvent } from "react";
import { api, messageOf } from "@/lib/client";
import { Problem, type TrackedJob } from "@/components/jobs/shared";

type Found = { title: string; company: string; location: string; salary: string; url: string; description: string; problem: string };

export default function AddJob({ initial, onAdded, onClose }: { /** Details already read from somewhere, ready to check. */ initial?: Found; onAdded: (job: TrackedJob, already: boolean) => void; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found | null>(initial || null);
  const [stage, setStage] = useState("saved");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [retryError, setRetryError] = useState<(() => void) | null>(null);
  const rememberRetry = (next: (() => void) | null) => setRetryError(() => next);
  const hintId = useId();
  const readMissing = !url.trim() && text.trim().length < 40;
  const saveMissing = !found?.title.trim();

  async function read(event?: FormEvent) {
    event?.preventDefault();
    setError("");
    rememberRetry(null);
    setBusy("Reading the advert…");
    try {
      setFound(await api<Found>("/api/jobs/import", { body: { url: url.trim(), text } }));
    } catch (reason) {
      rememberRetry(() => void read());
      setError(messageOf(reason));
    } finally {
      setBusy("");
    }
  }
  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (!found) return;
    setError("");
    rememberRetry(null);
    setBusy("Saving…");
    try {
      const { problem: _problem, ...job } = found;
      const saved = await api<{ job: TrackedJob; already: boolean }>("/api/jobs", { body: { ...job, stage } });
      onAdded(saved.job, saved.already);
    } catch (reason) {
      rememberRetry(() => void save());
      setError(messageOf(reason));
      setBusy("");
    }
  }
  const set = (key: keyof Found) => (event: { target: { value: string } }) => setFound((current) => (current ? { ...current, [key]: event.target.value } : current));

  return (
    <section aria-label="Add a job" className="panel p-4 sm:p-6" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold">{found ? "Check the details" : "Add a job"}</h2>
        <button type="button" className="button-quiet" onClick={onClose}>Close</button>
      </div>
      {error ? <div className="mt-3"><Problem message={error} onRetry={retryError ? () => retryError() : undefined} /></div> : null}
      {!found ? (
        <form onSubmit={read} className="mt-4 space-y-4">
          <label className="field"><span>Link to the advert</span><input autoFocus type="url" className="input-premium" placeholder="https://" value={url} onChange={(event) => setUrl(event.target.value)} /></label>
          <label className="field"><span>Or paste the job description</span><textarea className="textarea-premium !min-h-32" value={text} onChange={(event) => setText(event.target.value)} /></label>
          <div className="flex flex-wrap items-center gap-2">
            <button className="button-primary" disabled={Boolean(busy) || readMissing} aria-describedby={!busy && readMissing ? hintId : undefined}>{busy || "Read job"}</button>
            <button type="button" className="button-secondary" onClick={() => setFound({ title: "", company: "", location: "", salary: "", url: url.trim(), description: text, problem: "" })}>Fill in myself</button>
          </div>
          {!busy && readMissing ? <p id={hintId} className="text-sm text-muted-foreground">Paste a link to the advert, or at least 40 characters of the job description.</p> : null}
        </form>
      ) : (
        <form onSubmit={save} className="mt-4 space-y-4">
          {found.problem ? <p role="status" className="text-sm text-[hsl(var(--warning))]">{found.problem}</p> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field"><span>Job title</span><input autoFocus required maxLength={200} className="input-premium" value={found.title} onChange={set("title")} /></label>
            <label className="field"><span>Company</span><input maxLength={200} className="input-premium" value={found.company} onChange={set("company")} /></label>
            <label className="field"><span>Location</span><input maxLength={200} className="input-premium" value={found.location} onChange={set("location")} /></label>
            <label className="field"><span>Where is it up to?</span><select className="input-premium" value={stage} onChange={(event) => setStage(event.target.value)}><option value="saved">Saved</option><option value="applied">Already applied</option><option value="interview">Interviewing</option></select></label>
          </div>
          <label className="field"><span>Job description</span><textarea className="textarea-premium !min-h-40" value={found.description} onChange={set("description")} /></label>
          <div className="flex flex-wrap gap-2">
            <button className="button-primary" disabled={Boolean(busy) || saveMissing} aria-describedby={!busy && saveMissing ? hintId : undefined}>{busy || "Add to my jobs"}</button>
            {initial ? null : <button type="button" className="button-secondary" onClick={() => setFound(null)}>Back</button>}
          </div>
          {!busy && saveMissing ? <p id={hintId} className="text-sm text-muted-foreground">Add a job title to save this job.</p> : null}
        </form>
      )}
    </section>
  );
}
