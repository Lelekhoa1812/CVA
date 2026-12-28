"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "@/components/app/Icon";
import ApplyForMe, { canApply } from "@/components/jobs/ApplyForMe";
import AtsReport from "@/components/jobs/AtsReport";
import { CalendarLinks, InterviewDate } from "@/components/jobs/Dates";
import InterviewPrep, { type Prep } from "@/components/jobs/InterviewPrep";
import OfferForm from "@/components/jobs/OfferForm";
import SentDocuments from "@/components/jobs/SentDocuments";
import { isDue, niceDate, place, Problem, silentDays, Skeleton, StageChip, STAGE_LABEL, STAGES, type Application, type Stage, type TrackedJob } from "@/components/jobs/shared";
import ModuleShell from "@/components/ui/ModuleShell";
import { api, messageOf, useApi } from "@/lib/client";
import type { DocumentSummary } from "@/lib/documents/types";
import type { AtsReport as Report } from "@/lib/jobs/ats-report";
import { useAutosave, useUnsavedGuard } from "@/lib/unsaved";
import { safeLinkHref } from "@/lib/net/safe-link";

type Fit = { fitScore: number; recommendation: string; reasoningSummary: string; analysisSource: string; matchedRequirements: Array<{ requirement: string; coverage: "covered" | "partial" | "gap" }>; gapMap: Array<{ title: string; detail: string; mitigation: string; severity: string }> };
const VERDICT: Record<string, [string, string]> = { prioritize: ["Strong fit", "status-success"], consider: ["Possible fit", "status-warning"], skip: ["Weak fit", "status-danger"] };
const COVER = { covered: ["You have this", "status-success"], partial: ["Partly", "status-warning"], gap: ["Not shown", "status-danger"] } as const;
function JobDocuments({ leadId, jobTitle, company }: { leadId: string; jobTitle: string; company: string }) {
  const { data, error, reload, loading } = useApi<{ documents: DocumentSummary[] }>(`/api/documents?leadId=${leadId}`);
  const documents = data?.documents || [];
  return (
    <section className="panel space-y-3 p-4">
      <h2 className="text-sm font-semibold">Documents for this job</h2>
      {error ? <Problem message={error} onRetry={reload} /> : null}
      {loading && !data ? <p role="status" className="text-sm text-muted-foreground">Loading documents</p> : null}
      {!loading && !error && !documents.length ? (
        <div className="space-y-3">
          <p className="text-sm leading-6 text-muted-foreground">No designed resume or letter is linked to this job yet.</p>
          <div className="flex flex-col gap-2">
            <Link href={`/documents?${new URLSearchParams({ new: "resume", jobTitle, company, leadId })}`} className="button-secondary w-full">Design a resume for this job</Link>
            <Link href={`/documents?${new URLSearchParams({ new: "letter", jobTitle, company, leadId })}`} className="button-secondary w-full">Design a cover letter for this job</Link>
          </div>
        </div>
      ) : null}
      {documents.length ? (
        <ul className="divide-y divide-border">
          {documents.map((item) => (
            <li key={item.id}>
              <Link href={`/documents/${item.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm hover:underline">
                <span className="min-w-0 break-words font-medium">{item.title}</span>
                <span className="shrink-0 text-muted-foreground">{item.currentVersionId ? (item.kind === "letter" ? "Cover letter" : "Resume") : "Not finished"}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function FitView({ fit }: { fit: Fit }) {
  // Without the AI there is no judgement to show, so no verdict or score is claimed.
  const read = fit.analysisSource === "llm";
  const [label, tone] = VERDICT[fit.recommendation] || VERDICT.consider;
  return (
    <div className="mt-3 space-y-5 text-sm leading-6">
      {read ? <><div className="flex flex-wrap items-center gap-2"><span className={`status-chip ${tone}`}>{label}</span><span className="text-muted-foreground">{Math.round(fit.fitScore)} out of 100</span></div>
      <p className="max-w-[75ch]">{fit.reasoningSummary}</p></> : <p className="max-w-[75ch]">The AI was unavailable, so there is no score yet. Below are words from the advert compared with your profile. Assess again later for a proper reading.</p>}
      {fit.matchedRequirements?.length ? <ul className="divide-y divide-border">{fit.matchedRequirements.map((item) => <li key={item.requirement} className="flex items-start justify-between gap-4 py-2"><span className="min-w-0 break-words">{item.requirement}</span><span className={`status-chip whitespace-nowrap ${COVER[item.coverage][1]}`}>{COVER[item.coverage][0]}</span></li>)}</ul> : null}
      {read && fit.gapMap?.length ? <div><h3 className="font-semibold">Before you apply</h3><ul className="mt-1 space-y-2">{fit.gapMap.map((gap) => <li key={gap.title}><span className="font-medium">{gap.title}.</span> <span className="text-muted-foreground">{gap.mitigation || gap.detail}</span></li>)}</ul></div> : null}
    </div>
  );
}

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, setData, error, reload, loading } = useApi<{ job: TrackedJob; prep: Prep | null; fit: Fit | null; application: Application | null }>(`/api/jobs/${id}`);
  const [notes, setNotes] = useState("");
  const [notesFor, setNotesFor] = useState("");
  const [description, setDescription] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ at: string; text: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);
  const rememberRetry = (next: (() => void) | null) => setRetryAction(() => next);
  const [leaving, setLeaving] = useState(false);
  const job = data?.job;
  useEffect(() => { if (job) { setNotes(job.track?.notes || ""); setNotesFor(id); } }, [job?._id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (job) document.title = `${job.title} | CV Assistant`; }, [job]);

  /** Closing the question puts the keyboard back where it was. */
  const stay = () => { setLeaving(false); requestAnimationFrame(() => document.getElementById("stop-tracking")?.focus()); };

  async function run<T>(name: string, task: () => Promise<T>, done?: (value: T) => string | void): Promise<boolean> {
    if (busy) return false;
    setBusy(name);
    setMessage(null);
    setFailed(false);
    rememberRetry(null);
    try {
      const text = done?.(await task());
      if (text) setMessage({ at: name, text });
      return true;
    } catch (reason) {
      setFailed(true);
      rememberRetry(() => void run(name, task, done));
      setMessage({ at: name, text: messageOf(reason) });
      return false;
    } finally {
      setBusy("");
    }
  }
  const patch = (name: string, body: unknown, text: string) => run(name, () => api<{ job: TrackedJob }>(`/api/jobs/${id}`, { method: "PATCH", body }), (saved) => { setData((current) => (current ? { ...current, job: saved.job } : current)); return text; });
  // Notes save by themselves while the person types, so this never disables the rest of the page.
  async function saveNotes(text: string) {
    try {
      const saved = await api<{ job: TrackedJob }>(`/api/jobs/${id}`, { method: "PATCH", body: { notes: text } });
      setData((current) => (current ? { ...current, job: saved.job } : current));
      setFailed(false);
      rememberRetry(null);
      setMessage({ at: "notes", text: "Notes saved" });
    } catch (reason) {
      setFailed(true);
      rememberRetry(() => void saveNotes(text));
      setMessage({ at: "notes", text: messageOf(reason) });
    }
  }
  const storedNotes = job?.track?.notes || "";
  useAutosave(notesFor === id ? notes : storedNotes, storedNotes, (text) => void saveNotes(text), { path: `/api/jobs/${id}`, body: (text) => ({ notes: text }) });
  useUnsavedGuard(description !== null && description !== (job?.canonicalJobDescription || job?.snippet || ""));
  const note = (at: string) => (message?.at === at ? (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <p role={failed ? "alert" : "status"} className="text-sm text-muted-foreground">{message.text}</p>
      {failed && retryAction ? <button type="button" className="button-secondary min-h-11" onClick={() => retryAction()}>Try again</button> : null}
    </div>
  ) : null);

  if (error) return <ModuleShell title="Job"><Problem message={error} onRetry={reload} /></ModuleShell>;
  if (loading || !job) return <ModuleShell title="Job"><Skeleton /></ModuleShell>;
  const text = job.canonicalJobDescription || job.snippet || "";
  const stage = job.track?.stage;
  return (
    <ModuleShell title={job.title} description={`${place(job)}${job.salaryText ? `, ${job.salaryText}` : ""}`} actions={<Link href="/jobs" className="button-secondary">All jobs</Link>}>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <section className="panel p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Is it a good fit?</h2>
              <button type="button" className="button-secondary" aria-disabled={Boolean(busy)} onClick={() => void run("fit", () => api<{ fit: Fit }>(`/api/jobs/${id}/fit`, { method: "POST", body: {} }), (value) => setData((current) => (current ? { ...current, fit: value.fit } : current)))}>{busy === "fit" ? "Reading the advert…" : data?.fit ? "Assess again" : "Assess fit"}</button>
            </div>
            {data?.fit ? <FitView fit={data.fit} /> : <p className="mt-1 text-sm leading-6 text-muted-foreground">Compares what they ask for with your profile and preferences, and tells you what is missing.</p>}
            {note("fit")}
          </section>

          <section className="panel p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Keyword match</h2>
              <button type="button" className="button-secondary" aria-disabled={Boolean(busy)} onClick={() => void run("match", () => api<{ report: Report; description: string }>(`/api/jobs/${id}/match`, { method: "POST", body: {} }), (value) => { setReport(value.report); setData((current) => (current ? { ...current, job: { ...current.job, canonicalJobDescription: value.description } } : current)); })}>{busy === "match" ? "Checking…" : report ? "Check again" : "Check my profile"}</button>
            </div>
            {report ? <div className="mt-4"><AtsReport report={report} subject="profile" /></div> : <p className="mt-1 text-sm leading-6 text-muted-foreground">See which of this advert&apos;s keywords your profile covers, and which it does not.</p>}
            {note("match")}
          </section>

          <InterviewPrep jobId={id} prep={data.prep} disabled={Boolean(busy)} onChange={(change) => setData((current) => (current ? { ...current, prep: change(current.prep) } : current))} />

          <section className="panel p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Job description</h2>
              {description === null ? <button type="button" className="button-quiet" onClick={() => setDescription(text)}>{text ? "Edit" : "Add"}</button> : null}
            </div>
            {description === null ? (
              text ? <p className="mt-3 max-w-[75ch] whitespace-pre-line break-words text-sm leading-7">{text}</p> : <p className="mt-1 text-sm text-muted-foreground">No description yet. Add it so your resume and letter can be matched to it.</p>
            ) : (
              <div className="mt-3 space-y-3">
                <textarea aria-label="Job description" autoFocus className="textarea-premium !min-h-72" value={description} maxLength={40000} onChange={(event) => setDescription(event.target.value)} />
                <div className="flex gap-2"><button type="button" className="button-primary" disabled={Boolean(busy)} onClick={() => void patch("description", { description }, "Saved").then((saved) => { if (saved) setDescription(null); })}>Save</button><button type="button" className="button-secondary" onClick={() => setDescription(null)}>Cancel</button></div>
              </div>
            )}
            {note("description")}
          </section>
        </div>

        <aside className="space-y-6 xl:sticky xl:top-6">
          <section className="panel space-y-2 p-4">
            <h2 className="pb-1 text-sm font-semibold">Apply for this job</h2>
            <ApplyForMe job={job} application={data.application} />
            <Link href={`/resume?job=${id}`} className={canApply(job, data.application) ? "button-secondary w-full" : "button-primary w-full"}>Tailor my resume</Link>
            <Link href={`/generate?job=${id}`} className="button-secondary w-full">Write a cover letter</Link>
            <Link href={`/documents?${new URLSearchParams({ new: "resume", jobTitle: job.title || "", company: job.company || "", leadId: id })}`} className="button-secondary w-full">Design a resume in my own style</Link>
            <Link href={`/documents?${new URLSearchParams({ new: "letter", jobTitle: job.title || "", company: job.company || "", leadId: id })}`} className="button-secondary w-full">Design a cover letter in my own style</Link>
            {job.applicationUrl || job.listingUrl ? <a href={safeLinkHref(job.applicationUrl || job.listingUrl)} target="_blank" rel="noreferrer" className="button-secondary w-full">Open the advert <Icon name="link" className="h-4 w-4" /></a> : null}
          </section>
          <JobDocuments leadId={id} jobTitle={job.title || ""} company={job.company || ""} />
          {silentDays(job) ? (
            <section className="panel space-y-2 p-4 text-sm leading-6">
              <h2 className="font-semibold">No reply for {silentDays(job)} days</h2>
              <p className="text-muted-foreground">You could send a short note asking whether the role is still open. If you have moved on, mark it so your list stays current.</p>
              <button type="button" className="button-secondary" disabled={Boolean(busy)} onClick={() => void patch("stage", { stage: "rejected" }, "Marked as not selected")}>Mark not selected</button>
            </section>
          ) : null}
          {stage ? <SentDocuments job={job} disabled={Boolean(busy)} onSave={(body) => void patch("sent", body, "Saved")} note={note("sent")} /> : null}
          {stage === "offer" ? <OfferForm offer={job.track?.offer || null} disabled={Boolean(busy)} onSave={(offer) => void patch("offer", { offer }, "Offer saved")} note={note("offer")} /> : null}
          <section className="panel space-y-4 p-4">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Progress</h2>{stage ? <StageChip stage={stage} /> : null}</div>
            {stage ? (
              <>
                <label className="field"><span>Stage</span><select className="input-premium" value={stage} disabled={Boolean(busy)} onChange={(event) => void patch("stage", { stage: event.target.value as Stage }, "Stage saved")}>{STAGES.map((value) => <option key={value} value={value}>{STAGE_LABEL[value]}</option>)}</select></label>
                <label className="field"><span>Follow up on {isDue(job) ? <strong className="text-[hsl(var(--warning))]">(due now)</strong> : null}</span><input type="date" className="input-premium" value={job.track?.followUpOn || ""} onChange={(event) => void patch("stage", { followUpOn: event.target.value || null }, event.target.value ? "Reminder set" : "Reminder removed")} /></label>
                {job.track?.followUpOn ? <CalendarLinks job={job} kind="follow-up" /> : null}
                <InterviewDate job={job} busy={Boolean(busy)} onSave={(interviewAt) => void patch("stage", { interviewAt }, !interviewAt ? "Interview date removed" : ["saved", "applied"].includes(stage) ? "Interview saved, and the stage is now Interview" : "Interview saved")} />
                {note("stage")}
                <ol className="space-y-1 text-sm text-muted-foreground">{[...(job.track?.history || [])].reverse().map((entry, index) => <li key={index} className="flex justify-between gap-3"><span>{STAGE_LABEL[entry.stage]}</span><span>{niceDate(entry.at)}</span></li>)}</ol>
              </>
            ) : <button type="button" className="button-primary w-full" onClick={() => void patch("stage", { stage: "saved" }, "Now in My jobs")}>Track this job</button>}
          </section>
          {stage ? (
            <section className="panel p-4">
              <label className="field"><span>Notes</span><textarea className="textarea-premium !min-h-32" value={notes} maxLength={10000} onChange={(event) => setNotes(event.target.value)} onBlur={() => { if (notes !== storedNotes) void saveNotes(notes); }} /></label>
              {note("notes")}
              <div className="mt-4 border-t border-border pt-3">
                {leaving ? (
                  <div role="alertdialog" aria-label="Stop tracking" className="space-y-2 text-sm" onKeyDown={(event) => { if (event.key === "Escape") stay(); }}><p>Stop tracking this job? Its notes and dates will be deleted.</p><div className="flex gap-2"><button type="button" className="button-danger" onClick={() => void run("leave", () => api(`/api/jobs/${id}`, { method: "DELETE" }), () => router.push("/jobs"))}>Stop tracking</button><button type="button" autoFocus className="button-secondary" onClick={stay}>Keep it</button></div>{note("leave")}</div>
                ) : <button id="stop-tracking" type="button" className="button-quiet" onClick={() => setLeaving(true)}>Stop tracking</button>}
              </div>
            </section>
          ) : null}
        </aside>
      </div>
    </ModuleShell>
  );
}
