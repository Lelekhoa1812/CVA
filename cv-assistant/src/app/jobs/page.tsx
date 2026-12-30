"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Icon from "@/components/app/Icon";
import { useJobHistory } from "@/components/jobs/useJobHistory";
import AddJob from "@/components/jobs/AddJob";
import ApplyForMe from "@/components/jobs/ApplyForMe";
import { isDue, niceDate, niceTime, place, Problem, silentDays, Skeleton, STAGE_LABEL, STAGES, type Stage, type TrackedJob } from "@/components/jobs/shared";
import ModuleShell from "@/components/ui/ModuleShell";
import { api, messageOf, useApi } from "@/lib/client";
import { cn } from "@/lib/utils";

type Filter = "active" | "due" | "quiet" | "found" | Stage;
export default function JobsPage() {
  const { data, setData, error, reload, loading, stale, complete } = useJobHistory("tracked");
  const [filter, setFilter] = useState<Filter>("active");
  const found = useApi<{ jobs: TrackedJob[] }>(filter === "found" ? "/api/jobs?scope=found" : null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const [retryNotice, setRetryNotice] = useState<(() => void) | null>(null);
  const [moving, setMoving] = useState(false);
  useEffect(() => setAdding(new URLSearchParams(window.location.search).has("add")), []);

  const jobs = useMemo(() => data?.jobs || [], [data]);
  const match = (job: TrackedJob, by: Filter) => (by === "active" ? !["rejected", "withdrawn"].includes(job.track!.stage) : by === "due" ? isDue(job) : by === "quiet" ? silentDays(job) > 0 : job.track!.stage === by);
  const count = (by: Filter) => jobs.filter((job) => match(job, by)).length;
  const words = query.trim().toLowerCase();
  const shown = (filter === "found" ? found.data?.jobs || [] : jobs.filter((job) => match(job, filter))).filter((job) => (!words || `${job.title} ${job.company} ${job.location}`.toLowerCase().includes(words)));
  const filters: Array<[Filter, string]> = [["active", "Active"], ["due", "Follow up"], ["quiet", "No reply"], ...STAGES.map((stage) => [stage, STAGE_LABEL[stage]] as [Filter, string])];

  async function track(job: TrackedJob) {
    setNotice("");
    setRetryNotice(null);
    try {
      await api(`/api/jobs/${job._id}`, { method: "PATCH", body: { stage: "saved" } });
      found.setData({ jobs: (found.data?.jobs || []).filter((item) => item._id !== job._id) });
      setNotice(`${job.title} is now in your active jobs.`);
      reload();
    } catch (reason) {
      setNotice(messageOf(reason));
      setRetryNotice(() => () => void track(job));
    }
  }

  async function move(job: TrackedJob, stage: Stage) {
    const previousStage = job.track!.stage;
    setMoving(true);
    setNotice("");
    setRetryNotice(null);
    setData({ jobs: jobs.map((item) => (item._id === job._id ? { ...item, track: { ...item.track!, stage } } : item)) });
    try {
      const saved = await api<{ job: TrackedJob }>(`/api/jobs/${job._id}`, { method: "PATCH", body: { stage } });
      setData((current) => ({ jobs: (current?.jobs || []).map((item) => (item._id === job._id ? { ...item, ...saved.job } : item)) }));
      setNotice(`${job.title} moved to ${STAGE_LABEL[stage]}.`);
    } catch (reason) {
      setData((current) => current ? {
        jobs: current.jobs.map((item) => item._id === job._id && item.track?.stage === stage
          ? { ...item, track: { ...item.track, stage: previousStage } }
          : item),
      } : current);
      setNotice(messageOf(reason));
      setRetryNotice(() => () => void move(job, stage));
    } finally {
      setMoving(false);
    }
  }

  return (
    <ModuleShell title="My jobs" description="Every role you are following, from saved to offer." actions={adding ? null : <div className="flex flex-wrap gap-2">{jobs.length ? <Link href="/jobs/outcomes" className="button-secondary">What is working</Link> : null}{jobs.some((job) => job.track?.stage === "offer") ? <Link href="/jobs/offers" className="button-secondary">Compare offers</Link> : null}<Link href="/jobs/save" className="button-quiet">Save from other sites</Link><button id="add-job" type="button" className="button-primary" onClick={() => setAdding(true)}><Icon name="plus" className="h-4 w-4" /> Add a job</button></div>}>
      {adding ? <AddJob onClose={() => { setAdding(false); requestAnimationFrame(() => document.getElementById("add-job")?.focus()); }} onAdded={(job, already) => { setAdding(false); setFilter("active"); setNotice(already ? `You were already tracking ${job.title}.` : `${job.title} added.`); reload(); }} /> : null}
      {error ? <Problem message={error} onRetry={reload} /> : null}
      {loading && !data ? <Skeleton /> : null}
      {data && !complete ? <p role="status" className="text-sm text-muted-foreground">{stale ? (error ? "Refresh failed. Showing previous results, which may be out of date." : "Refreshing jobs. Showing previous results until loading finishes.") : error ? "Some jobs could not be loaded. Counts and search cover the jobs shown." : "Loading more jobs. Counts and search will update."}</p> : null}
      {complete && !jobs.length && !adding && filter !== "found" ? (
        <div className="panel max-w-2xl p-6">
          <h2 className="text-lg font-semibold">No jobs yet</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">Search for roles and press Track on the ones you like, or paste a link from an email. Applications sent by Auto Apply appear here by themselves.</p>
          <div className="mt-4 flex flex-wrap gap-2"><Link href="/search" className="button-primary">Find jobs</Link><button type="button" className="button-secondary" onClick={() => setAdding(true)}>Add by link</button><button type="button" className="button-quiet" onClick={() => setFilter("found")}>See jobs from past searches</button></div>
        </div>
      ) : null}
      {jobs.length || filter === "found" ? (
        <section className="panel overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-3 sm:p-4 xl:flex-row xl:items-center xl:justify-between">
            <div role="group" aria-label="Filter by stage" className="-mx-1 flex flex-wrap gap-1 px-1 py-1">
              {filters.filter(([key]) => key === "active" || key === filter || count(key)).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={cn("min-h-11 whitespace-nowrap rounded-lg px-3 text-sm font-medium", filter === key ? "bg-[hsl(var(--surface-2))] text-foreground" : "text-muted-foreground hover:bg-muted")}>{label} <span className="tabular-nums">{count(key)}</span></button>
              ))}
              <button type="button" aria-pressed={filter === "found"} onClick={() => setFilter("found")} className={cn("min-h-11 whitespace-nowrap rounded-lg px-3 text-sm font-medium", filter === "found" ? "bg-[hsl(var(--surface-2))] text-foreground" : "text-muted-foreground hover:bg-muted")}>Found or added</button>
            </div>
            <input type="search" aria-label="Search my jobs" placeholder="Search my jobs" className="input-premium xl:max-w-64" value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
          {filter === "found" ? <p className="px-4 py-2 text-sm text-muted-foreground">Showing up to 200 recently updated jobs, from past searches and jobs you added by link or by hand.</p> : null}
          <div className={cn("px-4", notice && "border-b border-border py-2.5")}>
            <p role={retryNotice ? "alert" : "status"} className="text-sm text-muted-foreground">{notice}</p>
            {retryNotice ? <button type="button" className="button-secondary mt-2 min-h-11" onClick={() => retryNotice()}>Try again</button> : null}
          </div>
          <ul className="divide-y divide-border">
            {shown.map((job) => (
              <li key={job._id} className="grid gap-x-6 gap-y-3 p-4 hover:bg-[hsl(var(--surface-2))] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center lg:grid-cols-[minmax(0,1fr)_11rem_21rem]">
                <div className="min-w-0">
                  <Link href={`/jobs/${job._id}`} className="inline-flex min-h-11 items-center break-words font-semibold text-foreground underline-offset-4 hover:underline">{job.title}</Link>
                  <p className="break-words text-sm text-muted-foreground">{place(job)}{job.salaryText ? `, ${job.salaryText}` : ""}</p>
                  {silentDays(job) ? <p className="mt-1"><span className="status-chip status-warning">No reply for {silentDays(job)} days</span></p> : null}
                </div>
                <p className={cn("text-sm sm:hidden lg:block", isDue(job) ? "font-semibold text-[hsl(var(--warning))]" : "text-muted-foreground")}>
                  {!job.track ? `Found ${niceDate(job.createdAt)}` : job.track!.interviewAt && new Date(job.track!.interviewAt) > new Date() ? `Interview ${niceTime(job.track!.interviewAt)}` : job.track!.followUpOn ? `${isDue(job) ? "Follow up now" : `Follow up ${niceDate(job.track!.followUpOn)}`}` : job.track!.appliedAt ? `Applied ${niceDate(job.track!.appliedAt)}` : `Saved ${niceDate(job.createdAt)}`}
                </p>
                {!job.track ? <button type="button" className="button-secondary" onClick={() => void track(job)}>Track</button> : <div className="flex flex-wrap items-center gap-2 sm:justify-end"><ApplyForMe job={job} application={job.application} compact /><select disabled={!complete || moving} aria-label={`Stage of ${job.title}`} className="input-premium !w-[9.5rem]" value={job.track!.stage} onChange={(event) => void move(job, event.target.value as Stage)}>
                  {STAGES.map((stage) => <option key={stage} value={stage}>{STAGE_LABEL[stage]}</option>)}
                </select></div>}
              </li>
            ))}
          </ul>
          {filter === "found" && found.loading ? <div className="p-4"><Skeleton rows={3} /></div> : null}
          {found.error && filter === "found" ? <Problem message={found.error} onRetry={found.reload} /> : null}
          {!shown.length && (filter === "found" ? !found.loading && !found.error : complete) ? <p className="p-6 text-sm text-muted-foreground">Nothing matches. <button type="button" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4" onClick={() => { setQuery(""); setFilter("active"); }}>Show active jobs</button></p> : null}
        </section>
      ) : null}
    </ModuleShell>
  );
}
