"use client";
import Link from "next/link";
import { useJobHistory } from "@/components/jobs/useJobHistory";
import { place, Problem, Skeleton } from "@/components/jobs/shared";
import ModuleShell from "@/components/ui/ModuleShell";
import { useApi } from "@/lib/client";
import { againstTarget, figures, money, type Offer } from "@/lib/jobs/offer";

export default function OffersPage() {
  const { data, error, reload, loading, stale, complete } = useJobHistory("offers");
  const settings = useApi<{ preferences: { targetMin: number; targetMax: number } }>("/api/account/preferences");
  const offers = (data?.jobs || []).filter((job) => job.track?.stage === "offer");
  const ready = offers.flatMap((job) => (job.track?.offer?.salary ? [{ job, offer: job.track.offer as Offer, figure: figures(job.track.offer as Offer) }] : []));
  const waiting = offers.filter((job) => !job.track?.offer?.salary);
  const target = settings.data?.preferences;
  const best = complete && ready.length > 1 ? Math.max(...ready.map((row) => row.figure.total)) : 0;
  type Row = (typeof ready)[number];
  const lines: Array<[string, (row: Row) => string]> = [
    ["Base salary", (row) => money(row.figure.base)],
    ["Super", (row) => `${money(row.figure.superPaid)} (${row.offer.superRate}%)`],
    ["Bonus", (row) => money(row.offer.bonus)],
    ["Other benefits", (row) => money(row.offer.extras)],
    ["Total a year", (row) => `${money(row.figure.total)}${best && row.figure.total === best ? ", highest" : ""}`],
    ["Annual leave", (row) => `${row.offer.leaveDays} days`],
    ["Hours a week", (row) => String(row.offer.hours)],
    ["Base per hour worked", (row) => (row.figure.perHour ? `$${row.figure.perHour.toFixed(2)}` : "")],
    ...(target && (target.targetMin || target.targetMax) ? [["Against your range", (row: Row) => againstTarget(row.figure.base, target.targetMin, target.targetMax)] as [string, (row: Row) => string]] : []),
    ["Other terms", (row) => row.offer.note],
  ];
  return (
    <ModuleShell title="Compare offers" description="Your offers in the same terms, before tax." actions={<Link href="/jobs" className="button-secondary">All jobs</Link>}>
      {error ? <Problem message={error} onRetry={reload} /> : null}
      {settings.error ? <Problem message={settings.error} onRetry={settings.reload} /> : null}
      {loading && !data ? <Skeleton /> : null}
      {data && !complete ? <p role="status" className="text-sm text-muted-foreground">{stale ? (error ? "Refresh failed. Showing previous offers, which may be out of date." : "Refreshing offers. Showing previous results until loading finishes.") : error ? "Some offers could not be loaded. Retry to compare all offers." : "Loading more offers."}</p> : null}
      {complete && !offers.length ? <div className="panel max-w-2xl p-6"><h2 className="text-lg font-semibold">No offers yet</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">When an employer makes an offer, set the job&apos;s stage to Offer and enter the terms on its page.</p><Link href="/jobs" className="button-primary mt-4">Go to My jobs</Link></div> : null}
      {waiting.length ? <div className="panel p-4 text-sm"><h2 className="font-semibold">Terms still to enter</h2><ul className="mt-2 space-y-1">{waiting.map((job) => <li key={job._id}><Link href={`/jobs/${job._id}`} className="inline-flex min-h-11 items-center break-words text-primary underline underline-offset-4">{job.title}, {place(job)}</Link></li>)}</ul></div> : null}
      {ready.length ? (
        <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label="Offers side by side">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead><tr className="border-b border-border"><th scope="col" className="p-3"><span className="sr-only">Term</span></th>{ready.map(({ job }) => <th key={job._id} scope="col" className="p-3 align-top"><Link href={`/jobs/${job._id}`} className="inline-flex min-h-11 items-center break-words font-semibold underline-offset-4 hover:underline">{job.title}</Link><span className="block font-normal text-muted-foreground">{place(job)}</span></th>)}</tr></thead>
            <tbody className="divide-y divide-border">{lines.map(([label, value]) => <tr key={label}><th scope="row" className="sticky left-0 bg-card p-3 font-medium text-muted-foreground">{label}</th>{ready.map((row) => <td key={row.job._id} className="whitespace-pre-line break-words p-3 align-top tabular-nums">{value(row)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : null}
      {ready.length && target && !target.targetMin && !target.targetMax ? <p className="text-sm text-muted-foreground">Add your salary range in <Link href="/settings" className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Settings</Link> to see each offer against it.</p> : null}
      {ready.length ? <p className="max-w-[75ch] text-sm leading-6 text-muted-foreground">Base per hour uses 260 weekdays less your annual leave. Public holidays, tax and salary packaging are not counted.</p> : null}
    </ModuleShell>
  );
}
