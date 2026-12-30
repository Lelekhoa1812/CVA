"use client";
import type { Offer } from "@/lib/jobs/offer";
import type { Sent } from "@/lib/jobs/sent";
export { silentDays } from "@/lib/jobs/silent";
import { cn } from "@/lib/utils";

export const STAGES = ["saved", "applied", "interview", "offer", "rejected", "withdrawn"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { saved: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Not selected", withdrawn: "Withdrawn" };
const STAGE_STYLE: Record<Stage, string> = { saved: "status-neutral", applied: "status-info", interview: "status-warning", offer: "status-success", rejected: "status-neutral", withdrawn: "status-neutral" };

export type TrackedJob = {
  _id: string; title: string; company: string; location: string; source: string; listingUrl: string; applicationUrl: string; salaryText?: string; canonicalJobDescription?: string; snippet?: string; createdAt: string; updatedAt: string;
  track?: { offer?: Offer | null; resume?: Sent | null; letter?: Sent | null; stage: Stage; notes: string; followUpOn: string | null; interviewAt?: string | null; calendarBefore?: { followUpOn?: string | null; interviewAt?: string | null } | null; appliedAt: string | null; updatedAt: string; history: Array<{ stage: Stage; at: string }> };
  application?: Application | null;
};

/** Where Auto Apply is up to with a job. */
export type Application = { sessionId: string; jobId: string; status: string; unsure: boolean; waiting: boolean; running: boolean };

export const niceTime = (value: string) => new Date(value).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const localDay = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const isDue = (job: TrackedJob) => Boolean(job.track?.followUpOn && job.track.followUpOn <= localDay());
export const niceDate = (value?: string | null) => (value ? new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "");
export const place = (job: { company?: string; location?: string }) => [job.company, job.location].filter(Boolean).join(", ") || "Company not listed";

export function StageChip({ stage }: { stage: Stage }) {
  return <span className={cn("status-chip whitespace-nowrap", STAGE_STYLE[stage])}>{STAGE_LABEL[stage]}</span>;
}
export function Skeleton({ rows = 4 }: { rows?: number }) {
  return <div role="status" aria-label="Loading" className="space-y-3">{Array.from({ length: rows }, (_, index) => <div key={index} className="h-16 animate-pulse rounded-2xl bg-muted" />)}</div>;
}
export function Problem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <span>{message}</span>
      {onRetry ? <button type="button" className="button-secondary" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}
