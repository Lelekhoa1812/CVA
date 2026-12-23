"use client";
import Link from "next/link";
import { Problem, Skeleton } from "@/components/jobs/shared";
import ModuleShell from "@/components/ui/ModuleShell";
import { useApi } from "@/lib/client";
import { interviewText, replyText, TOO_FEW, type OutcomeRow, type Outcomes } from "@/lib/jobs/outcome-text";

function Table({ title, note, rows }: { title: string; note?: string; rows: OutcomeRow[] }) {
  return (
    <section className="panel overflow-hidden">
      <div className="border-b border-border p-4 sm:px-6"><h2 className="text-lg font-semibold">{title}</h2>{note ? <p className="mt-1 max-w-[75ch] text-sm leading-6 text-muted-foreground">{note}</p> : null}</div>
      {rows.length ? (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={`${row.label}|${row.detail}`} className="grid gap-x-6 gap-y-1 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-6">
              <div className="min-w-0"><h3 className="break-words font-semibold">{row.label}</h3>{row.detail ? <p className="text-sm text-muted-foreground">{row.detail}</p> : null}</div>
              <div className="text-sm leading-6 sm:text-right"><p className="tabular-nums">{replyText(row)}</p><p className="tabular-nums">{interviewText(row)}</p>{row.tooFew ? <p className="text-muted-foreground">{TOO_FEW}</p> : null}</div>
            </li>
          ))}
        </ul>
      ) : <p className="p-4 text-sm leading-6 text-muted-foreground sm:px-6">Nothing to count yet. Auto Apply records which resume went out. For other applications, choose it under What you sent on the job.</p>}
    </section>
  );
}

export default function OutcomesPage() {
  const { data, error, reload, loading } = useApi<Outcomes>("/api/jobs/outcomes");
  return (
    <ModuleShell title="What is working" description="Replies and interviews from the jobs you have applied for, counted from the stages in My jobs." actions={<Link href="/jobs" className="button-secondary">All jobs</Link>}>
      {error ? <Problem message={error} onRetry={reload} /> : null}
      {loading ? <Skeleton /> : null}
      {data && !data.total.applications ? (
        <div className="panel max-w-2xl p-6">
          <h2 className="text-lg font-semibold">No applications to count yet</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">When you apply for a job, set its stage to Applied in My jobs. When the employer answers, change it to Interview, Offer or Not selected. The counts appear here.</p>
          <div className="mt-4 flex flex-wrap gap-2"><Link href="/jobs" className="button-primary">Go to My jobs</Link><Link href="/search" className="button-secondary">Find jobs</Link></div>
        </div>
      ) : null}
      {data?.total.applications ? (
        <>
          <section className="panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold">All applications</h2>
            <p className="mt-2 tabular-nums">{replyText(data.total)}. {interviewText(data.total)}.</p>
            <p className="mt-2 max-w-[75ch] text-sm leading-6 text-muted-foreground">A reply is an interview, an offer or a &quot;not selected&quot;. These counts show what has happened so far, not what will happen next. Keep the stages in My jobs up to date so they stay right.</p>
          </section>
          <Table title="By resume" note={data.unknownResume ? `${data.unknownResume} ${data.unknownResume === 1 ? "application is" : "applications are"} not in this list, because we do not know which resume was sent.` : undefined} rows={data.resumes} />
          <Table title="By job board" rows={data.boards} />
          <p className="text-sm text-muted-foreground">Both lists start with the most applications, not the best results.</p>
        </>
      ) : null}
    </ModuleShell>
  );
}
