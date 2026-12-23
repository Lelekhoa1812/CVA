"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "@/components/app/Icon";
import AtsReport from "@/components/jobs/AtsReport";
import { isDue, niceDate, place, Problem, Skeleton, StageChip, STAGE_LABEL, STAGES, type Stage, type TrackedJob } from "@/components/jobs/shared";
import ModuleShell from "@/components/ui/ModuleShell";
import { api, messageOf, useApi } from "@/lib/client";
import type { AtsReport as Report } from "@/lib/jobs/ats-report";
import { useAutosave, useUnsavedGuard } from "@/lib/unsaved";
import { safeLinkHref } from "@/lib/net/safe-link";

type Question = { id: string; question: string; why: string; kind: string; sourceLabels: string[]; situation: string; task: string; action: string; result: string; gap: string; notes: string };
type Fit = { fitScore: number; recommendation: string; reasoningSummary: string; analysisSource: string; matchedRequirements: Array<{ requirement: string; coverage: "covered" | "partial" | "gap" }>; gapMap: Array<{ title: string; detail: string; mitigation: string; severity: string }> };
type Prep = { questions: Question[]; askThem: string[]; updatedAt: string };
const STAR = [["Situation", "situation"], ["Task", "task"], ["Action", "action"], ["Result", "result"]] as const;

function PrepQuestion({ jobId, item }: { jobId: string; item: Question }) {
  const [notes, setNotes] = useState(item.notes || "");
  const [state, setState] = useState("");
  async function save() {
    if (notes === (item.notes || "")) return;
    setState("Saving…");
    try {
      await api(`/api/jobs/${jobId}/interview`, { method: "PATCH", body: { questionId: item.id, notes } });
      item.notes = notes;
      setState("Saved");
    } catch (reason) {
      setState(messageOf(reason));
    }
  }
  useAutosave(notes, item.notes || "", () => void save(), { path: `/api/jobs/${jobId}/interview`, body: (text) => ({ questionId: item.id, notes: text }) });
  return (
    <li className="py-1">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-sm font-semibold leading-6"><span aria-hidden="true" className="mt-1.5 h-0 w-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-current transition-transform group-open:rotate-90" />{item.question}</summary>
        <div className="space-y-3 pb-4 pl-5 text-sm leading-6">
          {item.why ? <p className="text-muted-foreground">{item.why}</p> : null}
          {STAR.some(([, key]) => item[key]) ? (
            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
              {STAR.filter(([, key]) => item[key]).map(([label, key]) => <div key={key} className="contents"><dt className="font-medium text-muted-foreground">{label}</dt><dd>{item[key]}</dd></div>)}
            </dl>
          ) : null}
          {item.sourceLabels?.length ? <p className="text-muted-foreground">From your profile: {item.sourceLabels.join("; ")}</p> : null}
          {item.gap ? <p className="text-[hsl(var(--warning))]">{item.gap}</p> : null}
          <label className="field"><span>Your notes {state ? <span role="status" className="font-normal text-muted-foreground">({state})</span> : null}</span><textarea className="textarea-premium !min-h-20" value={notes} maxLength={4000} onChange={(event) => setNotes(event.target.value)} onBlur={() => void save()} /></label>
        </div>
      </details>
    </li>
  );
}

const VERDICT: Record<string, [string, string]> = { prioritize: ["Strong fit", "status-success"], consider: ["Possible fit", "status-warning"], skip: ["Weak fit", "status-danger"] };
const COVER = { covered: ["You have this", "status-success"], partial: ["Partly", "status-warning"], gap: ["Not shown", "status-danger"] } as const;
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
  const { data, setData, error, reload, loading } = useApi<{ job: TrackedJob; prep: Prep | null; fit: Fit | null }>(`/api/jobs/${id}`);
  const [notes, setNotes] = useState("");
  const [notesFor, setNotesFor] = useState("");
  const [description, setDescription] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ at: string; text: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const job = data?.job;
  useEffect(() => { if (job) { setNotes(job.track?.notes || ""); setNotesFor(id); } }, [job?._id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (job) document.title = `${job.title} | CV Assistant`; }, [job]);

  async function run<T>(name: string, task: () => Promise<T>, done?: (value: T) => string | void): Promise<boolean> {
    setBusy(name);
    setMessage(null);
    try {
      const text = done?.(await task());
      if (text) setMessage({ at: name, text });
      return true;
    } catch (reason) {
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
      setMessage({ at: "notes", text: "Notes saved" });
    } catch (reason) {
      setMessage({ at: "notes", text: messageOf(reason) });
    }
  }
  const storedNotes = job?.track?.notes || "";
  useAutosave(notesFor === id ? notes : storedNotes, storedNotes, (text) => void saveNotes(text), { path: `/api/jobs/${id}`, body: (text) => ({ notes: text }) });
  useUnsavedGuard(description !== null && description !== (job?.canonicalJobDescription || job?.snippet || ""));
  const note = (at: string) => (message?.at === at ? <p role="status" className="mt-2 text-sm text-muted-foreground">{message.text}</p> : null);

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
              <button type="button" className="button-secondary" disabled={Boolean(busy)} onClick={() => void run("fit", () => api<{ fit: Fit }>(`/api/jobs/${id}/fit`, { method: "POST", body: {} }), (value) => setData((current) => (current ? { ...current, fit: value.fit } : current)))}>{busy === "fit" ? "Reading the advert…" : data?.fit ? "Assess again" : "Assess fit"}</button>
            </div>
            {data?.fit ? <FitView fit={data.fit} /> : <p className="mt-1 text-sm leading-6 text-muted-foreground">Compares what they ask for with your profile and preferences, and tells you what is missing.</p>}
            {note("fit")}
          </section>

          <section className="panel p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Keyword match</h2>
              <button type="button" className="button-secondary" disabled={Boolean(busy)} onClick={() => void run("match", () => api<{ report: Report; description: string }>(`/api/jobs/${id}/match`, { method: "POST", body: {} }), (value) => { setReport(value.report); setData((current) => (current ? { ...current, job: { ...current.job, canonicalJobDescription: value.description } } : current)); })}>{busy === "match" ? "Checking…" : report ? "Check again" : "Check my profile"}</button>
            </div>
            {report ? <div className="mt-4"><AtsReport report={report} subject="profile" /></div> : <p className="mt-1 text-sm leading-6 text-muted-foreground">See which of this advert&apos;s keywords your profile covers, and which it does not.</p>}
            {note("match")}
          </section>

          <section className="panel p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Interview preparation</h2>
              <button type="button" className="button-secondary" disabled={Boolean(busy)} onClick={() => { if (!data?.prep || window.confirm("Write new questions? Your notes on the current ones will be replaced.")) void run("prep", () => api<{ prep: Prep }>(`/api/jobs/${id}/interview`, { method: "POST", body: {} }), (value) => setData((current) => (current ? { ...current, prep: value.prep } : current))); }}>{busy === "prep" ? "Writing questions…" : data?.prep ? "Write new questions" : "Prepare me"}</button>
            </div>
            {busy === "prep" ? <p role="status" className="mt-2 text-sm text-muted-foreground">This usually takes one to two minutes.</p> : null}
            {data?.prep ? (
              <>
                <ol className="mt-3 divide-y divide-border">{data.prep.questions.map((item) => <PrepQuestion key={item.id} jobId={id} item={item} />)}</ol>
                {data.prep.askThem.length ? <><h3 className="mt-5 text-sm font-semibold">Questions to ask them</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">{data.prep.askThem.map((item) => <li key={item}>{item}</li>)}</ul></> : null}
              </>
            ) : <p className="mt-1 text-sm leading-6 text-muted-foreground">Likely questions for this role, with answers outlined from your own experience.</p>}
            {note("prep")}
          </section>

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
            <Link href={`/resume?job=${id}`} className="button-primary w-full">Tailor my resume</Link>
            <Link href={`/generate?job=${id}`} className="button-secondary w-full">Write a cover letter</Link>
            <Link href={`/documents?${new URLSearchParams({ new: "resume", jobTitle: job.title || "", company: job.company || "", leadId: id })}`} className="button-secondary w-full">Design a resume in my own style</Link>
            {job.applicationUrl || job.listingUrl ? <a href={safeLinkHref(job.applicationUrl || job.listingUrl)} target="_blank" rel="noreferrer" className="button-secondary w-full">Open the advert <Icon name="link" className="h-4 w-4" /></a> : null}
          </section>
          <section className="panel space-y-4 p-4">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Progress</h2>{stage ? <StageChip stage={stage} /> : null}</div>
            {stage ? (
              <>
                <label className="field"><span>Stage</span><select className="input-premium" value={stage} disabled={Boolean(busy)} onChange={(event) => void patch("stage", { stage: event.target.value as Stage }, "Stage saved")}>{STAGES.map((value) => <option key={value} value={value}>{STAGE_LABEL[value]}</option>)}</select></label>
                <label className="field"><span>Follow up on {isDue(job) ? <strong className="text-[hsl(var(--warning))]">(due now)</strong> : null}</span><input type="date" className="input-premium" value={job.track?.followUpOn || ""} onChange={(event) => void patch("stage", { followUpOn: event.target.value || null }, event.target.value ? "Reminder set" : "Reminder removed")} /></label>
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
                  <div role="alertdialog" aria-label="Stop tracking" className="space-y-2 text-sm"><p>Stop tracking this job? Its notes and dates will be deleted.</p><div className="flex gap-2"><button type="button" className="button-danger" onClick={() => void run("leave", () => api(`/api/jobs/${id}`, { method: "DELETE" }), () => router.push("/jobs"))}>Stop tracking</button><button type="button" autoFocus className="button-secondary" onClick={() => setLeaving(false)}>Keep it</button></div>{note("leave")}</div>
                ) : <button type="button" className="button-quiet" onClick={() => setLeaving(true)}>Stop tracking</button>}
              </div>
            </section>
          ) : null}
        </aside>
      </div>
    </ModuleShell>
  );
}
