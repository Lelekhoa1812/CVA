"use client";

import { useState } from "react";
import { useApi } from "@/lib/client";
import Link from "next/link";
import { EMPLOYMENT_TYPE_OPTIONS, SEARCH_SOURCES, SOURCE_LABELS, WORKPLACE_MODE_OPTIONS } from "@/lib/search/types";
import { cn } from "@/lib/utils";
import { Chip, Disclosure, Field, Spinner, timeAgo } from "./ui";
import { Problem } from "@/components/jobs/shared";
import type { AutoApplyController } from "./useAutoApply";

const WORKPLACE_LABELS: Record<string, string> = { any: "Any workplace", remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };
const EMPLOYMENT_LABELS: Record<string, string> = { any: "Any type", "full-time": "Full-time", "part-time": "Part-time", contract: "Contract", internship: "Internship" };

const YES_NO = [
  { value: "", label: "Ask me each time" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const HANDS = [
  { id: "all", applyMode: "agent_submit", label: "Apply for me", hint: "Good fits are approved, filled in and sent without you. Sent applications cannot be taken back." },
  { id: "approve", applyMode: "agent_submit", label: "I approve, it applies", hint: "You read each one and approve it. We fill in the form and send it. A required question it missed is answered from your profile, or waits for you." },
  { id: "check", applyMode: "agent_check", label: "It fills in, I send", hint: "We fill in each form and leave it open. You press Submit." },
  { id: "none", applyMode: "manual", label: "I do it myself", hint: "You open each form and use the Autofill bookmark." },
] as const;

function Select({ value, onChange, children, id }: { value: string; onChange: (value: string) => void; children: React.ReactNode; id?: string }) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="input-premium min-h-11">
      {children}
    </select>
  );
}

export default function BriefStep({ c }: { c: AutoApplyController }) {
  const { brief, setBrief, prefs, setPrefs } = c;
  // What is typed is shown as typed, so the field can be empty for a moment. The number is corrected when the person leaves it.
  const [limitText, setLimitText] = useState<string | null>(null);
  const starting = Boolean(c.busy.start);
  const locked = c.running || starting;
  const profileMissing = c.hasProfile === false;
  const { data: documents, error: documentsError, reload: reloadDocuments } = useApi<{ documents: Array<{ id: string; kind: string; title: string; currentVersionId: string | null }> }>("/api/documents");
  const resumes = (documents?.documents || []).filter((item) => item.kind === "resume" && item.currentVersionId);
  const hands = brief.applyMode === "agent_submit" ? (brief.autoApproveMinFit ? "all" : "approve") : brief.applyMode === "agent_check" ? "check" : "none";
  const unanswered = [!prefs.workRights && "right to work", !prefs.salaryExpectation && "salary", !prefs.noticePeriod && "notice period"].filter(Boolean) as string[];
  const importantMissing = unanswered.length > 0;
  const listed = unanswered.join(", ").replace(/, ([^,]*)$/, " and $1");
  const resumeName = resumes.find((item) => item.id === brief.resumeDocumentId)?.title || "plain resume";
  const extra = [brief.seniority, brief.workplaceMode !== "any", brief.employmentType !== "any", brief.mustHaveKeywords, brief.excludeKeywords, brief.companyBlacklist].filter(Boolean).length;
  const optionsNow = [brief.mode === "ai_coaching" ? "We pick the best matches" : "You pick from the matches", resumeName, `${brief.selectedSources.length} job sites`, extra ? `${extra} filter${extra === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");

  return (
    <div className="space-y-6">
      {profileMissing ? (
        <div className="status-chip status-warning !flex !rounded-2xl !p-4 !text-sm !font-normal" role="alert">
          <span>
            Your profile is empty. <Link href="/profile" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Import your CV on the Profile page</Link> so applications can be tailored to you.
          </span>
        </div>
      ) : null}

      <section aria-labelledby="brief-role" className="space-y-4">
        <div>
          <h2 id="brief-role" className="text-foreground font-semibold text-lg">What role are you after?</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_8rem]">
          <Field label="Role or job title">
            <input
              value={brief.prompt}
              onChange={(event) => setBrief({ prompt: event.target.value })}
              placeholder="e.g. AI Engineer"
              className="input-premium min-h-11"
              disabled={locked}
              autoComplete="off"
            />
          </Field>
          <Field label="Location">
            <input
              value={brief.location}
              onChange={(event) => setBrief({ location: event.target.value })}
              placeholder="e.g. Melbourne"
              className="input-premium min-h-11"
              disabled={locked}
              autoComplete="off"
            />
          </Field>
          <Field label="How many at most">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              value={limitText ?? brief.applicationLimit}
              onChange={(event) => {
                setLimitText(event.target.value);
                if (event.target.value) setBrief({ applicationLimit: Math.max(1, Math.min(50, Math.round(Number(event.target.value)) || 1)) });
              }}
              onBlur={() => setLimitText(null)}
              className="input-premium min-h-11"
              disabled={locked}
            />
          </Field>
        </div>

        <fieldset className="space-y-2" disabled={locked}>
          <legend className="text-muted-foreground text-xs font-medium">How much should it do once an application is written?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {HANDS.map((option) => (
              <label key={option.id} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors", hands === option.id ? "border-primary/50 bg-[hsl(var(--surface-2))]" : "border-border/80 hover:border-primary/30")}>
                <input type="radio" name="hands" checked={hands === option.id} onChange={() => setBrief({ applyMode: option.applyMode, autoApproveMinFit: option.id === "all" ? 70 : 0 })} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
                <span>
                  <span className="text-foreground block text-sm font-semibold">{option.label}</span>
                  <span className="text-muted-foreground block text-xs leading-5">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {hands === "all" ? (
            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              <Field label="Send on its own when the fit is" hint="Drafts with a gap, a weak guess or a claim to check always wait for you.">
                <Select id="auto-approve" value={String(brief.autoApproveMinFit)} onChange={(value) => setBrief({ autoApproveMinFit: Number(value) })}>
                  <option value="80">80 or higher</option>
                  <option value="70">70 or higher</option>
                  <option value="62">62 or higher (every shortlisted role)</option>
                </Select>
              </Field>
            </div>
          ) : null}
          {brief.applyMode !== "manual" && !c.agentAvailable ? (
            <p className="text-muted-foreground max-w-prose text-xs leading-5" role="note">
              This needs the helper running on your computer, where it uses its own Chrome window. In the project folder, run <code className="text-foreground font-semibold">npm run agent</code>. Approved applications wait for it for up to 12 hours.
            </p>
          ) : null}
        </fieldset>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void c.start()} disabled={locked || profileMissing} className="button-primary min-h-12 px-7 disabled:cursor-not-allowed">
          {starting ? <Spinner /> : null}
          {starting ? "Starting…" : c.activeId ? "Search again" : "Find & prepare applications"}
        </button>
        {c.activeId ? (
          <button type="button" onClick={() => void c.start({ fresh: true })} disabled={locked || profileMissing} className="button-secondary min-h-12 disabled:cursor-not-allowed">
            Start a new search
          </button>
        ) : null}
        <p className="text-muted-foreground text-xs leading-5">{c.prefsDirty ? "Your usual answers are saved when you start." : "Takes about two minutes."}</p>
      </div>
      {importantMissing && !c.prefsFailed ? (
        <p className="text-muted-foreground !mt-3 max-w-prose text-sm leading-6">Most forms ask for your {listed}. Add {unanswered.length === 1 ? "it" : "them"} under Your usual answers, or those applications will wait for you.</p>
      ) : null}

      <div className="space-y-3">
        <Disclosure title="Your usual answers" meta={c.prefsFailed ? "Could not be loaded" : importantMissing ? `Missing ${listed}` : "Ready"} defaultOpen={c.prefsFailed}>
          <p className="text-muted-foreground max-w-prose text-sm leading-6">
            Employers ask the same personal questions every time. Answer them once and every application fills them in. Nothing sensitive is ever guessed.
          </p>
        {c.prefsFailed ? (
          <div role="alert" className="surface-subtle flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm leading-6">
            <p>Your saved answers could not be loaded. They are still in your account, and applications still use them.</p>
            <button type="button" className="button-secondary min-h-11" onClick={() => void c.reloadPrefs()}>Try again</button>
          </div>
        ) : <>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Right to work in Australia">
            <input value={prefs.workRights} onChange={(event) => setPrefs({ workRights: event.target.value })} placeholder="e.g. Australian citizen, or visa type" className="input-premium min-h-11" />
          </Field>
          <Field label="Need visa sponsorship?">
            <Select value={prefs.requiresSponsorship} onChange={(value) => setPrefs({ requiresSponsorship: value as "" | "yes" | "no" })}>
              {YES_NO.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </Field>
          <Field label="Salary expectation">
            <input value={prefs.salaryExpectation} onChange={(event) => setPrefs({ salaryExpectation: event.target.value })} placeholder="e.g. $150,000 + super" className="input-premium min-h-11" />
          </Field>
          <Field label="Notice period / start date">
            <input value={prefs.noticePeriod} onChange={(event) => setPrefs({ noticePeriod: event.target.value })} placeholder="e.g. 2 weeks" className="input-premium min-h-11" />
          </Field>
          <Field label="Current location">
            <input value={prefs.currentLocation} onChange={(event) => setPrefs({ currentLocation: event.target.value })} placeholder="e.g. Melbourne, VIC" className="input-premium min-h-11" />
          </Field>
          <Field label="Open to relocating?">
            <Select value={prefs.willingToRelocate} onChange={(value) => setPrefs({ willingToRelocate: value as "" | "yes" | "no" })}>
              {YES_NO.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </Field>
          <Field label="Happy with hybrid / in-office?">
            <Select value={prefs.hybridOk} onChange={(value) => setPrefs({ hybridOk: value as "" | "yes" | "no" })}>
              {YES_NO.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </Field>
          <Field label="GitHub URL" hint="Optional">
            <input value={prefs.github} onChange={(event) => setPrefs({ github: event.target.value })} placeholder="github.com/you" className="input-premium min-h-11" />
          </Field>
        </div>
        <label className="surface-subtle flex cursor-pointer items-start gap-3 rounded-xl p-4">
          <input
            type="checkbox"
            checked={prefs.standingConsent === "yes"}
            onChange={(event) => setPrefs({ standingConsent: event.target.checked ? "yes" : "" })}
            className="mt-1 h-5 w-5 shrink-0"
          />
          <span className="text-sm leading-6">
            <span className="text-foreground block font-semibold">Confirm privacy, terms and background-check consents for me</span>
            <span className="text-muted-foreground block">
              Employers ask you to agree to their privacy policy, terms or a background check. Tick this once and those boxes are filled for you. Statements about your own history, such as a criminal record or a conflict of interest, are never confirmed for you.
            </span>
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="button-secondary min-h-11" disabled={!c.prefsDirty || Boolean(c.busy.savePrefs)} onClick={() => void c.act("savePrefs", () => c.savePrefs())}>
            {c.busy.savePrefs ? <Spinner /> : null}Save answers
          </button>
          <p className="text-muted-foreground text-xs leading-5">{c.prefsDirty ? "Unsaved changes. Saving also fills them into applications that were waiting on you." : "Saved to your account."}</p>
        </div>
        </>}
        </Disclosure>
        <Disclosure title="Search options" meta={optionsNow}>
        <Field label="Resume to send" hint={resumes.length ? "A copy is fixed when each application is prepared. You can open it in Review." : "Make one in Documents to send your own design."}>
          {documentsError ? <Problem message={documentsError} onRetry={reloadDocuments} /> : null}
          <Select id="resume-to-send" value={brief.resumeDocumentId} onChange={(value) => setBrief({ resumeDocumentId: value })}>
            <option value="">Plain resume from your profile</option>
            {resumes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </Select>
        </Field>
          <fieldset className="space-y-1.5" disabled={locked}>
            <legend className="text-muted-foreground text-xs font-medium">Who picks the roles?</legend>
            <div className="grid gap-2">
              {(
                [
                  ["ai_coaching", "Pick for me", "Applies your limit to the best matches and prepares them all."],
                  ["manual_curate", "I'll choose", "Shows ranked roles; prepares only the ones you select."],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                    brief.mode === value ? "border-primary/50 bg-[hsl(var(--surface-2))]" : "border-border/80 hover:border-primary/30",
                  )}
                >
                  <input type="radio" name="mode" checked={brief.mode === value} onChange={() => setBrief({ mode: value })} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
                  <span>
                    <span className="text-foreground block text-sm font-semibold">{label}</span>
                    <span className="text-muted-foreground block text-xs leading-5">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        <fieldset disabled={locked} className="space-y-2">
          <legend className="text-muted-foreground text-xs font-medium">Where to look</legend>
          <div className="flex flex-wrap gap-2">
            {SEARCH_SOURCES.map((source) => {
              const on = brief.selectedSources.includes(source);
              return (
                <label
                  key={source}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
                    on ? "border-primary/50 bg-[hsl(var(--surface-2))] text-foreground" : "border-border/80 text-muted-foreground hover:border-primary/30",
                  )}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={on}
                    onChange={() => setBrief({ selectedSources: on ? brief.selectedSources.filter((item) => item !== source) : [...brief.selectedSources, source] })}
                  />
                  <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", on ? "bg-primary" : "bg-border")} />
                  {SOURCE_LABELS[source]}
                </label>
              );
            })}
            <Chip tone="success" title="Employer career sites are always searched">Company career sites</Chip>
          </div>
        </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Seniority">
              <input value={brief.seniority} onChange={(event) => setBrief({ seniority: event.target.value })} placeholder="e.g. Senior" className="input-premium min-h-11" />
            </Field>
            <Field label="Workplace">
              <Select value={brief.workplaceMode} onChange={(value) => setBrief({ workplaceMode: value })}>
                {WORKPLACE_MODE_OPTIONS.map((option) => <option key={option} value={option}>{WORKPLACE_LABELS[option]}</option>)}
              </Select>
            </Field>
            <Field label="Employment type">
              <Select value={brief.employmentType} onChange={(value) => setBrief({ employmentType: value })}>
                {EMPLOYMENT_TYPE_OPTIONS.map((option) => <option key={option} value={option}>{EMPLOYMENT_LABELS[option]}</option>)}
              </Select>
            </Field>
            <Field label="Must mention" hint="Comma separated">
              <input value={brief.mustHaveKeywords} onChange={(event) => setBrief({ mustHaveKeywords: event.target.value })} placeholder="python, llm" className="input-premium min-h-11" />
            </Field>
            <Field label="Exclude keywords" hint="Roles containing these are skipped">
              <input value={brief.excludeKeywords} onChange={(event) => setBrief({ excludeKeywords: event.target.value })} placeholder="security clearance" className="input-premium min-h-11" />
            </Field>
            <Field label="Skip these companies">
              <input value={brief.companyBlacklist} onChange={(event) => setBrief({ companyBlacklist: event.target.value })} placeholder="Acme, Globex" className="input-premium min-h-11" />
            </Field>
          </div>
        </Disclosure>
      </div>

      {c.sessions.length ? (
        <section aria-labelledby="brief-history" className="space-y-3">
          <h3 id="brief-history" className="text-foreground text-sm font-semibold">Previous searches</h3>
          <ul className="grid gap-2 2xl:grid-cols-2">
            {c.sessions.slice(0, 6).map((session) => (
              <li key={session._id} className="flex min-w-0 items-stretch gap-1">
                <button
                  type="button"
                  onClick={() => c.resumeSession(session)}
                  aria-current={session._id === c.activeId ? "true" : undefined}
                  className={cn(
                    "surface-subtle flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-4 py-2 text-left",
                    session._id === c.activeId && "border-primary/50",
                  )}
                >
                  <span className="min-w-0">
                    <span className="text-foreground block truncate text-sm font-medium">{session.prompt || "Untitled search"}</span>
                    <span className="text-muted-foreground block truncate text-xs">{session.filters?.location || "Australia"} · {timeAgo(session.updatedAt)}</span>
                  </span>
                  <span className="text-muted-foreground text-xs font-semibold">Open</span>
                </button>
                <button
                  type="button"
                  className="button-quiet min-h-11 self-center text-xs"
                  disabled={Boolean(c.busy[`delete:${session._id}`])}
                  aria-label={`Delete the search ${session.prompt || "without a title"}`}
                  onClick={() => { if (window.confirm("Delete this search, its roles and its prepared applications? Jobs in your tracker stay. This cannot be undone.")) void c.deleteSearch(session); }}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
