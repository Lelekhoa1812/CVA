"use client";

import { useCallback, useMemo, useState } from "react";
import { ATS_LABELS, type AtsProvider } from "@/lib/auto-apply/ats";
import { buildBookmarklet } from "@/lib/auto-apply/autofill-script";
import { encodePackForFragment, type AutofillPack } from "@/lib/auto-apply/pack";
import { autoApplyApi } from "./api";
import { Chip, Disclosure, EmptyState, Spinner } from "./ui";
import type { AutoApplyController } from "./useAutoApply";
import type { JobSummary } from "./types";

const FRAGMENT_LIMIT = 24000;

function Bookmarklet() {
  const href = useMemo(() => buildBookmarklet(), []);
  // React blocks javascript: hrefs in JSX, so the bookmarklet link is set on the element directly.
  const ref = useCallback((node: HTMLAnchorElement | null) => {
    if (node) node.setAttribute("href", href);
  }, [href]);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a ref={ref} onClick={(event) => event.preventDefault()} draggable className="button-primary min-h-11 cursor-grab" title="Drag this to your bookmarks bar">
        Autofill with CV Assistant
      </a>
      <button
        type="button"
        className="button-secondary min-h-11 px-3 text-xs"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(href);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? "Copied. Make a bookmark and paste it as the address" : "Copy bookmarklet code"}
      </button>
    </div>
  );
}

const AGENT_TONES: Record<string, "success" | "warning" | "danger" | "info"> = { submitted: "success", ready: "info", blocked: "warning", failed: "danger", uncertain: "warning" };
const AGENT_LABELS: Record<string, string> = { submitted: "Applied", ready: "Filled in", blocked: "Stopped", failed: "Form rejected it", uncertain: "Sent? Check first" };

function AgentLine({ job, where }: { job: JobSummary; where: string }) {
  const agent = job.agent;
  if (agent?.running) return <p className="text-muted-foreground mt-3 flex items-center gap-2 text-sm" role="status"><Spinner />{agent.step || "Opening the form"}</p>;
  if (!agent?.status) return null;
  const added = agent.added || [];
  return (
    <div className="mt-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-foreground min-w-0 max-w-prose break-words leading-6">{agent.status === "ready" ? `${agent.filled} of ${agent.total} fields filled. Nothing was sent.${agent.waiting ? " Press Submit in its tab." : ""}` : job.status === "applied" ? "The employer's page confirmed it." : agent.reason}</span>
        {where === "here" ? <a className="text-muted-foreground hover:text-foreground text-xs font-semibold underline underline-offset-4" href={`/api/auto-apply/job/${job._id}/agent/screenshot`} target="_blank" rel="noreferrer">What the agent saw</a> : null}
      </div>
      {added.length ? (
        <details>
          <summary className="text-foreground cursor-pointer font-semibold">{added.length} {added.length === 1 ? "answer" : "answers"} the agent added on the form</summary>
          <dl className="mt-2 space-y-2">{added.map((entry) => <div key={entry.label}><dt className="text-muted-foreground">{entry.label}</dt><dd className="text-foreground break-words">{entry.value} <span className="text-muted-foreground">({entry.source === "saved" ? "from your saved answers" : entry.source === "default" ? "the usual answer, not one of yours" : "written from your profile"})</span></dd></div>)}</dl>
        </details>
      ) : null}
    </div>
  );
}

function AgentPanel({ c, jobs }: { c: AutoApplyController; jobs: JobSummary[] }) {
  const submitting = c.brief.applyMode === "agent_submit";
  const approved = jobs.filter((job) => job.status === "approved");
  const working = approved.find((job) => job.agent?.running);
  const waiting = approved.filter((job) => job.agent?.waiting);
  // One that may already have arrived is never offered for sending again.
  const left = approved.filter((job) => !job.agent?.waiting && !job.agent?.running && job.agent?.status !== "uncertain" && (submitting || job.agent?.status !== "ready"));
  const stoppedBefore = left.filter((job) => job.agent?.status === "blocked" || job.agent?.status === "failed").length;
  const busy = Boolean(c.busy.agentRun);
  // Forms that stopped it before are only tried again when nothing else is left, because the applicant may have fixed what it reported.
  const force = left.length > 0 && stoppedBefore === left.length;
  const run = () => void c.act("agentRun", () => autoApplyApi.agentRun(c.activeId!, force), submitting ? "The agent is applying." : "The agent is filling in your approved applications.");
  return (
    <section aria-labelledby="agent-panel" className="surface-subtle flex flex-wrap items-start justify-between gap-3 rounded-2xl p-4 sm:p-5">
      <div className="min-w-0 flex-1 basis-72">
        <h3 id="agent-panel" className="text-foreground text-sm font-semibold">
          {waiting.length ? `${waiting.length} ${waiting.length === 1 ? "form needs" : "forms need"} you` : working ? `Working on ${working.title} at ${working.company}` : left.length ? "The agent is ready" : "Nothing left for the agent to do"}
        </h3>
        <p className="text-muted-foreground mt-1 max-w-prose text-sm leading-6">
          {waiting.length
            ? "Do what each tab in the agent's Chrome window asks, then leave it open. It carries on by itself."
            : submitting
              ? "It fills in each approved form in its own Chrome window and sends it. A CAPTCHA, a sign-in or a question only you can answer waits for you there."
              : "It fills in each approved form in its own Chrome window and leaves it open for you to send."}
        </p>
      </div>
      {left.length && !working ? (
        <button type="button" className="button-primary min-h-11" disabled={busy} onClick={run}>
          {busy ? <Spinner /> : null}{force ? `Try ${left.length} again` : submitting ? `Apply to ${left.length} now` : `Fill in ${left.length} now`}
        </button>
      ) : null}
    </section>
  );
}

/** What needs the applicant comes first, then what is moving, then the rest. */
function urgency(job: JobSummary) {
  if (job.status === "applied") return 5;
  if (job.agent?.waiting) return 0;
  if (job.agent?.status === "uncertain") return 1;
  if (job.agent?.running) return 2;
  return job.agent?.status ? 3 : 4;
}

function StatusChip({ job }: { job: JobSummary }) {
  const agent = job.agent;
  if (job.status === "applied") return <Chip tone="success">Applied</Chip>;
  if (agent?.running) return <Chip tone="info">In progress</Chip>;
  if (agent?.waiting) return <Chip tone="warning">Waiting for you</Chip>;
  if (agent?.status) return <Chip tone={AGENT_TONES[agent.status] || "neutral"}>{AGENT_LABELS[agent.status] || agent.status}</Chip>;
  return <Chip tone="info">Approved</Chip>;
}

function ApplyCard({ job, c }: { job: JobSummary; c: AutoApplyController }) {
  const [confirming, setConfirming] = useState(false);
  const [hint, setHint] = useState("");
  const busy = Boolean(c.busy[`apply:${job._id}`]);
  const applied = job.status === "applied";
  // When the agent does the applying, opening a form by hand is the fallback, not the main action.
  const agentLed = c.agentAvailable && c.brief.applyMode !== "manual";
  const provider = job.ats?.provider as AtsProvider | undefined;

  async function openForm() {
    setHint("");
    await c.act(`apply:${job._id}`, async () => {
      const { pack, applyUrl, text } = await autoApplyApi.pack(job._id);
      const json = JSON.stringify(pack);
      let copied = false;
      try {
        await navigator.clipboard.writeText(json);
        copied = true;
      } catch {
        copied = false;
      }
      const fragment = encodePackForFragment(pack as AutofillPack);
      const target = fragment.length < FRAGMENT_LIMIT ? `${applyUrl}#cva=${fragment}` : applyUrl;
      const opened = window.open(target, "_blank", "noopener");
      setHint(
        opened
          ? copied
            ? "Form opened and the pack is on your clipboard. Click the Autofill bookmark on that page."
            : "Form opened. Click the Autofill bookmark on that page."
          : `Your browser blocked the new tab. Open ${applyUrl} yourself, then click the Autofill bookmark.`,
      );
      void text;
    });
  }

  async function copyText() {
    await c.act(`apply:${job._id}`, async () => {
      const { text } = await autoApplyApi.pack(job._id);
      await navigator.clipboard.writeText(text);
      setHint("Answers copied. Paste them into the form.");
    });
  }

  return (
    <li className="surface-subtle rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-foreground break-words text-base font-semibold leading-snug">{job.title}</h3>
          <p className="text-muted-foreground break-words text-sm">{job.company} · {job.location}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip job={job} />
          <Chip tone="neutral">{provider && provider !== "unknown" ? ATS_LABELS[provider] : "Employer site"}</Chip>
        </div>
      </div>
      <AgentLine job={job} where={c.agentWhere} />
      {job.agent?.running ? null : <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void openForm()} disabled={busy} className={applied || agentLed ? "button-secondary min-h-11" : "button-primary min-h-11"}>
          {busy ? <Spinner /> : null}{applied ? "Open form again" : agentLed ? "Open form myself" : "Open form & copy pack"}
        </button>
        <button type="button" onClick={() => void copyText()} disabled={busy} className="button-secondary min-h-11">Copy answers as text</button>
        {!applied && !confirming ? (
          <button type="button" onClick={() => setConfirming(true)} className="min-h-11 rounded-full px-4 text-sm font-semibold text-muted-foreground hover:text-foreground">I submitted it</button>
        ) : null}
        {confirming ? (
          <span className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm submission">
            <span className="text-muted-foreground text-sm">Did you press Submit on the employer&apos;s site?</span>
            <button type="button" className="button-primary min-h-11" disabled={busy} onClick={() => void c.act(`apply:${job._id}`, () => autoApplyApi.markApplied(job._id), "Marked as applied.").then(() => setConfirming(false))}>Yes, mark applied</button>
            <button type="button" className="button-secondary min-h-11" onClick={() => setConfirming(false)}>Not yet</button>
          </span>
        ) : null}
        {applied ? (
          <button type="button" className="min-h-11 rounded-full px-4 text-sm font-semibold text-muted-foreground hover:text-foreground" onClick={() => void c.act(`apply:${job._id}`, () => autoApplyApi.markApplied(job._id, true))}>Undo</button>
        ) : null}
        <button type="button" className="min-h-11 rounded-full px-4 text-sm font-semibold text-muted-foreground hover:text-foreground" onClick={() => { void c.openJob(job._id); c.setStep("review"); }}>View answers</button>
      </div>}
      {!applied && job.agent?.status === "uncertain" ? (
        <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="What did you find?">
          <span className="text-muted-foreground text-sm">It will not be sent again until you check. What did you find?</span>
          <button type="button" className="button-secondary min-h-11" disabled={busy} onClick={() => void c.act(`apply:${job._id}`, () => autoApplyApi.markApplied(job._id), "Marked as applied.")}>It arrived</button>
          <button type="button" className="button-secondary min-h-11" disabled={busy} onClick={() => void c.act(`apply:${job._id}`, () => autoApplyApi.markNotSent(job._id), "Cleared. This role can be tried again.")}>It was not sent</button>
        </div>
      ) : null}
      {hint ? <p role="status" className="text-muted-foreground mt-3 text-sm leading-6">{hint}</p> : null}
    </li>
  );
}

function ManualSetup() {
  return (
    <section aria-labelledby="how-autofill" className="surface-subtle space-y-4 rounded-2xl p-4 sm:p-5">
      <h3 id="how-autofill" className="text-foreground text-sm font-semibold">One-time setup, then two clicks per application</h3>
      <ol className="text-muted-foreground grid gap-3 text-sm leading-6 sm:grid-cols-3">
        <li><span className="text-foreground font-semibold">1. Install.</span> Drag this button to your bookmarks bar (once).</li>
        <li><span className="text-foreground font-semibold">2. Open.</span> Press “Open form & copy pack” on any application below.</li>
        <li><span className="text-foreground font-semibold">3. Fill.</span> On the employer page click the bookmark. It fills the form and highlights anything left for you.</li>
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Bookmarklet />
        <p className="text-muted-foreground text-xs leading-5">Runs only in your own browser tab. It never presses Submit, solves CAPTCHAs, or sends your data anywhere.</p>
      </div>
    </section>
  );
}

export default function ApplyStep({ c }: { c: AutoApplyController }) {
  const jobs = (c.data?.jobs || []).filter((job) => job.status === "approved" || job.status === "applied");
  const applied = jobs.filter((job) => job.status === "applied").length;

  if (!jobs.length) {
    return <EmptyState title="Nothing approved yet" body="Approve prepared applications in the Review step. They will appear here ready to open and autofill." action={<button type="button" className="button-primary min-h-11" onClick={() => c.setStep("review")}>Go to Review</button>} />;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-foreground font-semibold text-lg">Apply</h2>
        <p className="text-muted-foreground text-sm leading-6">
          {applied} of {jobs.length} applied.
        </p>
      </div>

      {c.agentAvailable ? <AgentPanel c={c} jobs={jobs} /> : null}

      {c.agentAvailable && c.brief.applyMode !== "manual" ? <Disclosure title="Fill in a form yourself instead"><ManualSetup /></Disclosure> : <ManualSetup />}

      <ul className="space-y-3">{[...jobs].sort((a, b) => urgency(a) - urgency(b)).map((job) => <ApplyCard key={job._id} job={job} c={c} />)}</ul>
    </div>
  );
}
