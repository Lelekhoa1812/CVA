"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Application, TrackedJob } from "@/components/jobs/shared";
import { buildApiUrl } from "@/lib/api";
import { api, messageOf } from "@/lib/client";
import { safeLinkHref } from "@/lib/net/safe-link";

type Refusal = { error: string; code?: string };
const OPEN: Record<string, string> = { selected: "See progress", preparing: "See progress", needs_input: "Review application", prepared: "Review application", approved: "Finish applying", applied: "See the application" };
const applicationHref = (application: { sessionId: string; jobId: string }) => `/auto-apply?${new URLSearchParams({ session: application.sessionId, job: application.jobId })}`;
const openLabel = (application?: Application | null) => (!application ? "" : application.unsure ? "Check what happened" : OPEN[application.status] || "");
/** Whether there is something to start or go back to. A job already applied for by hand has neither. */
export const canApply = (job: TrackedJob, application?: Application | null) => !job.track || job.track.stage === "saved" || Boolean(openLabel(application));

/** Starts the application for one job, or goes back to it. When it cannot, it says why and offers what still works. */
export default function ApplyForMe({ job, application, compact = false }: { job: TrackedJob; application?: Application | null; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Refusal | null>(null);
  const [link, setLink] = useState("");
  const label = openLabel(application);
  if (!canApply(job, application)) return null;
  // Once the job has moved past Saved the list stays about the reply, so the way back is on the job's own page.
  if (compact && job.track && job.track.stage !== "saved") return null;
  if (label && application) return <Link href={applicationHref(application)} className={compact ? "button-secondary" : "button-primary w-full"} aria-label={compact ? `${label}: ${job.title}` : undefined}>{label}</Link>;

  async function start(anyway = false) {
    setBusy(true);
    setProblem(null);
    try {
      // Read here and not through api(), because the reason decides what is offered next.
      const response = await fetch(buildApiUrl(`/api/jobs/${job._id}/apply`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anyway }) });
      const result = await response.json().catch(() => null);
      if (response.ok && result?.sessionId) return router.push(applicationHref(result));
      setProblem({ error: result?.error || "Something went wrong. Please try again.", code: result?.code });
    } catch {
      setProblem({ error: "Could not reach the server. Check your connection and try again." });
    }
    setBusy(false);
  }
  async function saveLink(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api(`/api/jobs/${job._id}`, { method: "PATCH", body: { applicationUrl: link.trim() } });
      await start();
    } catch (reason) {
      setProblem({ error: messageOf(reason), code: "no_link" });
      setBusy(false);
    }
  }
  const advert = job.applicationUrl || job.listingUrl;
  return (
    <>
      <button type="button" className={compact ? "button-secondary" : "button-primary w-full"} disabled={busy} aria-label={compact ? `Apply for me: ${job.title}` : undefined} onClick={() => void start()}>{busy ? "Checking…" : "Apply for me"}</button>
      {!compact && !problem ? <p className="pb-1 text-sm leading-6 text-muted-foreground">We fill in the employer&apos;s form and write the letter, using the settings and resume from your last Auto Apply search. If you told that search to apply without asking, this one is sent the same way once nothing needs your check.</p> : null}
      {problem ? (
        <div role="alert" className="order-last w-full basis-full space-y-3 rounded-2xl border border-border bg-[hsl(var(--surface-2))] p-3 text-left text-sm leading-6">
          <p>{problem.error}</p>
          {problem.code === "no_link" ? (
            <form onSubmit={saveLink} className="space-y-2">
              <label className="field"><span>Link to the advert or form</span><input type="url" required maxLength={2000} placeholder="https://" className="input-premium" value={link} onChange={(event) => setLink(event.target.value)} /></label>
              <button className="button-primary" disabled={busy || !link.trim()}>Save link and apply</button>
            </form>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {problem.code === "closed" ? <><button type="button" className="button-secondary" disabled={busy} onClick={() => void start(true)}>Apply anyway</button>{advert ? <a href={safeLinkHref(advert)} target="_blank" rel="noreferrer" className="button-secondary">Open the advert<span className="sr-only"> (opens in a new tab)</span></a> : null}</> : null}
            {problem.code === "profile" ? <Link href="/profile" className="button-secondary">Go to my profile</Link> : null}
            {compact && problem.code === "no_link" ? <><Link href={`/resume?job=${job._id}`} className="button-secondary">Tailor my resume</Link><Link href={`/generate?job=${job._id}`} className="button-secondary">Write a cover letter</Link></> : null}
            {!problem.code ? <button type="button" className="button-secondary min-h-11" disabled={busy} onClick={() => void start()}>Try again</button> : null}
            <button type="button" className="button-quiet" onClick={() => setProblem(null)}>Close</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
