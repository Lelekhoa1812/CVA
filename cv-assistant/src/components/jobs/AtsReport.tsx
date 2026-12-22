"use client";
import type { AtsReport as Report, JobKeyword } from "@/lib/jobs/ats-report";

function Words({ title, note, words, tone }: { title: string; note: string; words: JobKeyword[]; tone: string }) {
  if (!words.length) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold">{title} <span className="font-normal text-muted-foreground">({words.length})</span></h3>
      <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{note}</p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {words.map((word) => <li key={word.term} className={`status-chip ${tone}`}>{word.term}{word.must ? <span className="font-normal">required</span> : null}</li>)}
      </ul>
    </div>
  );
}

/** Shows only what was counted. It is a keyword check, and says so: no employer's system is being simulated. */
export default function AtsReport({ report, subject = "resume" }: { report: Report; subject?: "resume" | "profile" }) {
  const total = report.matched.length + report.addable.length + report.gaps.length;
  return (
    <div className="space-y-5">
      <p className="text-sm leading-6">
        Your {subject} has <strong>{report.matched.length} of the {total}</strong> keywords in this advert
        {report.mustScore !== null ? <>, and <strong>{report.mustScore}%</strong> of the required ones</> : null}.
        {report.basis === "words" ? " The AI was unavailable, so these are simply the advert's most frequent words." : ""}
      </p>
      <Words title="In your profile, missing here" note="You have these. Add them where they are true for this role." words={report.addable} tone="status-warning" />
      <Words title="Not in your profile" note="Leave these out unless you have the experience. If you do, add it to your profile first." words={report.gaps} tone="status-danger" />
      <Words title="Matched" note="These already appear." words={report.matched} tone="status-success" />
    </div>
  );
}
