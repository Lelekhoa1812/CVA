"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import Icon, { type IconName } from "@/components/app/Icon";
import { isDue, place, Problem, Skeleton, StageChip, STAGE_LABEL, type Stage, type TrackedJob } from "@/components/jobs/shared";
import ModuleShell from "@/components/ui/ModuleShell";
import { useJobHistory } from "@/components/jobs/useJobHistory";
import { useApi } from "@/lib/client";

type Profile = { name?: string; experiences?: unknown[]; projects?: unknown[]; skills?: string };
type Session = { _id: string; status: string; title?: string; prompt?: string };
type Step = { icon: IconName; title: string; text: string; href: string; action: string };

function nextSteps(profile: Profile | null, jobs: TrackedJob[], sessions: Session[], newJobs: number): Step[] {
  const steps: Step[] = [];
  if (!profile?.experiences?.length) steps.push({ icon: "person", title: "Add your experience", text: "Import your current resume. Everything else is written from it.", href: "/profile", action: "Import resume" });
  for (const job of jobs.filter(isDue).slice(0, 3)) steps.push({ icon: "clock", title: `Follow up with ${job.company || "the employer"}`, text: job.title, href: `/jobs/${job._id}`, action: "Open job" });
  if (newJobs) steps.push({ icon: "search", title: newJobs === 1 ? "1 new job for you" : `${newJobs} new jobs for you`, text: "Your job alerts found them since you last looked.", href: "/search/new", action: "See new jobs" });
  if (sessions.some((session) => session.status === "awaiting_review")) steps.push({ icon: "send", title: "Applications are ready to check", text: "Auto Apply has prepared them and is waiting for you.", href: "/auto-apply", action: "Review" });
  for (const job of jobs.filter((item) => item.track?.stage === "interview").slice(0, 2)) steps.push({ icon: "letter", title: `Prepare for ${job.company || job.title}`, text: "See likely questions and answers from your own experience.", href: `/jobs/${job._id}`, action: "Prepare" });
  const saved = jobs.filter((item) => item.track?.stage === "saved");
  if (saved[0]) steps.push({ icon: "resume", title: saved.length === 1 ? "Apply for your saved job" : `Apply for your ${saved.length} saved jobs`, text: `Start with ${saved[0].title}${saved[0].company ? ` at ${saved[0].company}` : ""}.`, href: `/jobs/${saved[0]._id}`, action: "Start" });
  if (!jobs.length) steps.push({ icon: "search", title: "Find a job to apply for", text: "Search six job boards at once, or add a link you already have.", href: "/search", action: "Find jobs" });
  return steps.slice(0, 5);
}

function Tool({ href, icon, children }: { href: string; icon: IconName; children: ReactNode }) {
  return <Link href={href} className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-muted"><Icon name={icon} className="h-[1.15rem] w-[1.15rem] text-primary" />{children}</Link>;
}

export default function Home() {
  const profile = useApi<{ profile: Profile | null }>("/api/profile");
  const jobs = useJobHistory("tracked");
  const sessions = useApi<{ sessions: Session[] }>("/api/auto-apply/session");
  const alerts = useApi<{ count: number }>("/api/searches/alerts");
  const failed = profile.error || jobs.error || sessions.error || alerts.error;
  const ready = Boolean(profile.data && jobs.complete && sessions.data && alerts.data);
  const list = jobs.data?.jobs || [];
  const steps = ready ? nextSteps(profile.data!.profile, list, sessions.data?.sessions || [], alerts.data?.count || 0) : [];
  const first = profile.data?.profile?.name?.trim().split(/\s+/)[0];
  const stages: Stage[] = ["saved", "applied", "interview", "offer"];
  const reload = () => { profile.reload(); jobs.reload(); sessions.reload(); alerts.reload(); };
  return (
    <ModuleShell title={first ? `Hello, ${first}` : "Welcome to CV Assistant"} description={ready ? (steps.length ? "Here is what to do next." : "You are up to date. Search again when you want more roles.") : undefined}>
      {failed ? <Problem message={failed} onRetry={reload} /> : null}
      {!ready && !failed ? <Skeleton /> : null}
      {ready ? (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="min-w-0 space-y-6">
            {steps.length ? (
              <ol className="panel divide-y divide-border">
                {steps.map((step, index) => (
                  <li key={`${step.href}-${step.title}`} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
                    <Icon name={step.icon} className="hidden h-6 w-6 text-primary sm:block" />
                    <div className="min-w-0 flex-1"><h2 className="break-words font-semibold">{step.title}</h2><p className="break-words text-sm leading-6 text-muted-foreground">{step.text}</p></div>
                    <Link href={step.href} className={index === 0 ? "button-primary" : "button-secondary"} aria-label={`${step.action}: ${step.title}`}>{step.action}</Link>
                  </li>
                ))}
              </ol>
            ) : <Link href="/search" className="button-primary">Find jobs</Link>}
            {list.length ? (
              <section>
                <div className="flex items-end justify-between gap-3"><h2 className="text-lg font-semibold">My jobs</h2><Link href="/jobs" className="button-quiet">See all</Link></div>
                <p className="mt-1 text-sm text-muted-foreground">{stages.map((stage) => `${list.filter((job) => job.track?.stage === stage).length} ${STAGE_LABEL[stage].toLowerCase()}`).join(", ")}</p>
                <ul className="panel mt-3 divide-y divide-border">
                  {list.slice(0, 5).map((job) => (
                    <li key={job._id}><Link href={`/jobs/${job._id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-[hsl(var(--surface-2))]"><span className="min-w-0"><span className="block truncate text-sm font-semibold">{job.title}</span><span className="block truncate text-sm text-muted-foreground">{place(job)}</span></span><StageChip stage={job.track!.stage} /></Link></li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
          <nav aria-label="Tools" className="panel p-2">
            <Tool href="/search" icon="search">Find jobs</Tool>
            <Tool href="/jobs?add=1" icon="plus">Add a job by link</Tool>
            <Tool href="/documents?new=resume" icon="files">Design a resume in your own style</Tool>
            <Tool href="/resume" icon="resume">Make a resume</Tool>
            <Tool href="/generate" icon="letter">Write a cover letter</Tool>
            <Tool href="/auto-apply" icon="send">Apply automatically</Tool>
          </nav>
        </div>
      ) : null}
    </ModuleShell>
  );
}
