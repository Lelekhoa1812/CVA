"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { niceDate, Problem, Skeleton } from "@/components/jobs/shared";
import ResultCard from "@/components/search/ResultCard";
import { announceSeen } from "@/components/search/useNewJobCount";
import ModuleShell from "@/components/ui/ModuleShell";
import { api, messageOf, useApi } from "@/lib/client";
import { SOURCE_LABELS, type JobSearchResult, type SearchSource } from "@/lib/search/types";

type Batch = { id: string; title: string; fresh: boolean; checkedAt: string; quiet: SearchSource[]; jobIds: string[]; jobs: JobSearchResult[] };

/** What the alerts found. Opening the page clears the count, and the same jobs stay here until newer ones arrive. */
export default function NewJobsPage() {
  const { data, error, reload } = useApi<{ searches: Batch[] }>("/api/searches/new");
  const [seenError, setSeenError] = useState("");
  const markSeen = (seen: Array<{ id: string; jobIds: string[] }>) => {
    setSeenError("");
    void api("/api/searches/new", { body: { seen } }).then(announceSeen, (reason) => setSeenError(messageOf(reason) || "Could not clear the new-job count. Try again."));
  };
  useEffect(() => {
    const seen = (data?.searches || []).filter((batch) => batch.fresh).map(({ id, jobIds }) => ({ id, jobIds }));
    if (seen.length) markSeen(seen);
  }, [data]);
  return (
    <ModuleShell title="New jobs" description="Found by your alerts. Track the ones you like to keep them in My jobs." actions={<Link href="/search" className="button-secondary">Find jobs</Link>}>
      {error ? <Problem message={error} onRetry={reload} /> : null}
      {seenError ? <Problem message={seenError} onRetry={() => markSeen((data?.searches || []).filter((batch) => batch.fresh).map(({ id, jobIds }) => ({ id, jobIds })))} /> : null}
      {!data && !error ? <Skeleton /> : null}
      {data && !data.searches.length ? <section className="panel p-4 sm:p-6"><h2 className="text-lg font-semibold">You have no alerts yet</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Run a search first. Then open Find jobs again and switch on alerts for it under Recent searches.</p><Link href="/search" className="button-primary mt-4 inline-flex">Find jobs</Link></section> : null}
      <div className="space-y-6">
        {data?.searches.map((batch) => (
          <section key={batch.id} className="panel p-4 sm:p-6">
            <h2 className="break-words text-lg font-semibold">{batch.title}</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {batch.fresh ? `${batch.jobs.length} new since you last looked.` : batch.jobs.length ? "Nothing newer. These are the jobs from last time." : "Nothing new yet. We check once a day."} Last checked {niceDate(batch.checkedAt)}.
              {batch.quiet.length ? ` ${batch.quiet.map((source) => SOURCE_LABELS[source] || source).join(", ")} did not finish answering, so some jobs may be missing. We try again at the next check.` : ""}
            </p>
            {batch.jobs.length ? <ul className="mt-4 grid gap-4 md:grid-cols-2">{batch.jobs.map((job) => <li key={job.id} className="grid min-w-0"><ResultCard result={job} duplicateCount={1} archived={false} onToggleArchive={() => undefined} /></li>)}</ul> : null}
          </section>
        ))}
      </div>
    </ModuleShell>
  );
}
