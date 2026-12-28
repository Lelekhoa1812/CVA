"use client";

import { useEffect } from "react";
import ActivityRail from "@/components/auto-apply/ActivityRail";
import ApplyStep from "@/components/auto-apply/ApplyStep";
import BriefStep from "@/components/auto-apply/BriefStep";
import MatchesStep from "@/components/auto-apply/MatchesStep";
import ReviewStep from "@/components/auto-apply/ReviewStep";
import Stepper from "@/components/auto-apply/Stepper";
import { Spinner } from "@/components/auto-apply/ui";
import { useAutoApply } from "@/components/auto-apply/useAutoApply";
import { Problem } from "@/components/jobs/shared";
import GlassPanel from "@/components/ui/GlassPanel";
import ModuleShell from "@/components/ui/ModuleShell";
import { cn } from "@/lib/utils";

export default function AutoApplyPage() {
  const c = useAutoApply();
  const counts = c.data?.counts;
  const reviewCount = (counts?.prepared || 0) + (counts?.needs_input || 0);
  const applyCount = (counts?.approved || 0) + (counts?.applied || 0);

  // Auto-dismiss success/info toasts; errors stay until dismissed.
  const { notice, setNotice } = c;
  useEffect(() => {
    if (!notice || notice.kind === "error") return;
    const timer = window.setTimeout(() => setNotice((current) => (current?.id === notice.id ? null : current)), 5000);
    return () => window.clearTimeout(timer);
  }, [notice, setNotice]);

  const steps = [
    { id: "brief" as const, label: "Brief", hint: "Role and how to apply", enabled: true, done: Boolean(c.activeId) },
    { id: "matches" as const, label: "Matches", hint: "Ranked roles", count: counts?.total || undefined, enabled: c.steps.matches || c.running, done: c.steps.review },
    { id: "review" as const, label: "Review", hint: "Answers and cover letters", count: reviewCount || undefined, enabled: c.steps.review, done: c.steps.apply },
    { id: "apply" as const, label: "Apply", hint: "Open and autofill", count: applyCount || undefined, enabled: c.steps.apply, done: Boolean(counts?.applied && counts.applied === applyCount) },
  ];

  return (
    <ModuleShell title="Auto Apply" description="Tell us the role. We find openings, read each employer's form and prepare complete applications." actions={counts?.total ? <p className="text-sm text-muted-foreground"><strong className="text-foreground">{counts.total}</strong> found, <strong className="text-foreground">{(counts.prepared || 0) + (counts.approved || 0)}</strong> ready, <strong className="text-foreground">{counts.applied || 0}</strong> applied</p> : null}>
      <Stepper steps={steps} current={c.step} onSelect={c.setStep} />

      {notice ? (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={cn("status-chip !flex !items-start !justify-between !gap-3 !rounded-2xl !px-4 !py-3 !text-sm !font-medium", notice.kind === "error" ? "status-danger" : notice.kind === "success" ? "status-success" : "status-info")}
        >
          <span className="break-words">{notice.message}</span>
          <span className="flex shrink-0 items-center gap-3">
            {c.sessionsFailed || c.retryNotice ? (
              <button type="button" className="button-secondary min-h-11" onClick={() => { if (c.sessionsFailed) void c.reloadWorkspace(); else c.retryNotice?.(); }}>
                Try again
              </button>
            ) : null}
            <button type="button" className="min-h-11 shrink-0 text-xs font-semibold underline underline-offset-4" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </span>
        </div>
      ) : null}
      {c.sessionsFailed && !notice ? <Problem message="Could not load your sessions. Try again." onRetry={() => void c.reloadWorkspace()} /> : null}
      {c.prefsFailed && c.step !== "brief" ? <Problem message="Your saved answers could not be loaded. They are still in your account, and applications still use them." onRetry={() => void c.reloadPrefs()} /> : null}

      {/* Reviewing needs room for the letter and the answers, so the activity goes below until the screen is wide. */}
      <div className={cn("grid gap-6", c.step === "review" ? "2xl:grid-cols-[minmax(0,1fr)_320px]" : "xl:grid-cols-[minmax(0,1fr)_320px]")}>
        <GlassPanel className="min-w-0 p-4 sm:p-6" as="section">
          {c.loading ? (
            <div className="text-muted-foreground flex items-center gap-3 py-10 text-sm" aria-busy="true">
              <Spinner /> Loading your workspace…
            </div>
          ) : c.step === "brief" ? (
            <BriefStep c={c} />
          ) : c.step === "matches" ? (
            <MatchesStep c={c} />
          ) : c.step === "review" ? (
            <ReviewStep c={c} />
          ) : (
            <ApplyStep c={c} />
          )}
        </GlassPanel>
        <div className={c.step === "review" ? "2xl:sticky 2xl:top-6 2xl:self-start" : "xl:sticky xl:top-6 xl:self-start"}>
          <ActivityRail c={c} />
        </div>
      </div>
    </ModuleShell>
  );
}
