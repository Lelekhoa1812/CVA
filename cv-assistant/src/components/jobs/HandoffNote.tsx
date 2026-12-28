import Link from "next/link";
import type { HandoffJob } from "@/components/jobs/useHandoffJob";

export default function HandoffNote({ job, loading, error, reload }: { job: HandoffJob | null; loading: boolean; error: string; reload?: () => void }) {
  if (loading) return <p role="status" className="panel p-4 text-sm text-muted-foreground">Reading the job advert…</p>;
  if (error) {
    return (
      <div role="alert" className="panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <p>{error} You can paste the job description below instead.</p>
        {reload ? <button type="button" className="button-secondary min-h-11" onClick={reload}>Try again</button> : null}
      </div>
    );
  }
  if (!job) return null;
  return (
    <p role="status" className="panel p-4 text-sm leading-6">
      For <Link href={`/jobs/${job.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">{job.title}{job.company ? ` at ${job.company}` : ""}</Link>.
      {job.description.length < 300 ? " Only a short summary of the advert was available, so paste the full description below for a better result." : " The job description is filled in."}
    </p>
  );
}
