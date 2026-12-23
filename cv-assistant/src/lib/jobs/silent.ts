export const QUIET_AFTER_DAYS = 14;

/** Days without any answer since applying, once that is long enough to mention. */
export function silentDays(job: { track?: { stage: string; appliedAt: string | Date | null; interviewAt?: string | Date | null } }, now = Date.now()): number {
  if (job.track?.stage !== "applied" || !job.track.appliedAt || job.track.interviewAt) return 0;
  const days = Math.floor((now - new Date(job.track.appliedAt).getTime()) / 86_400_000);
  return days >= QUIET_AFTER_DAYS ? days : 0;
}
