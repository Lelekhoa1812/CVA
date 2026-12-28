"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { useUnsavedGuard } from "@/lib/unsaved";

const PART = { situation: "Situation", task: "Task", action: "Action", result: "Result" } as const;
type Feedback = { worked: string[]; missing: Array<{ part: keyof typeof PART; note: string }>; improve: string; improveFrom: string[]; check: string[] };
export type Practice = { answer: string; at: string; feedback: Feedback | null };

function FeedbackView({ feedback }: { feedback: Feedback }) {
  return (
    <div className="surface-subtle space-y-4 rounded-2xl p-4">
      {feedback.worked.length ? <div><h4 className="font-semibold">What worked</h4><ul className="mt-1 list-disc space-y-1 pl-5">{feedback.worked.map((line) => <li key={line}>{line}</li>)}</ul></div> : null}
      <div>
        <h4 className="font-semibold">What is missing</h4>
        {feedback.missing.length ? <ul className="mt-1 space-y-1">{feedback.missing.map((item) => <li key={item.part}><span className="font-medium">{PART[item.part]}:</span> {item.note}</li>)}</ul> : <p className="mt-1">Nothing important. Your answer tells the whole story.</p>}
      </div>
      <div><h4 className="font-semibold">Try this</h4><p className="mt-1">{feedback.improve}</p>{feedback.improveFrom.length ? <p className="mt-1 text-muted-foreground">From your profile: {feedback.improveFrom.join("; ")}</p> : null}</div>
      {feedback.check.length ? <div><h4 className="font-semibold">Worth checking</h4><ul className="mt-1 space-y-1">{feedback.check.map((line) => <li key={line}>{line}</li>)}</ul><Link href="/profile" className="button-quiet mt-1">Open my profile</Link></div> : null}
    </div>
  );
}

/** One typed answer to one question, with feedback. The last answer is kept. */
export default function InterviewPractice({ jobId, questionId, saved, onSaved }: { jobId: string; questionId: string; saved?: Practice; onSaved: (practice: Practice) => void }) {
  const field = useId();
  const [answer, setAnswer] = useState(saved?.answer || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const text = answer.trim();
  const changed = text !== (saved?.answer || "");
  useUnsavedGuard(Boolean(text) && changed);
  async function ask() {
    setBusy(true);
    setError("");
    try {
      onSaved((await api<{ practice: Practice }>(`/api/jobs/${jobId}/interview/practice`, { body: { questionId, answer: text } })).practice);
    } catch (reason) {
      const message = messageOf(reason);
      setError(message);
      // The server says so when it kept the answer, and only then does leaving the page lose nothing.
      if (message.startsWith("Your answer is saved")) onSaved({ answer: text, at: new Date().toISOString(), feedback: null });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <div className="field">
        <label htmlFor={field} className="text-sm font-medium">Practise your answer</label>
        <textarea id={field} aria-describedby={`${field}-help`} className="textarea-premium !min-h-32" value={answer} maxLength={4000} readOnly={busy} onChange={(event) => setAnswer(event.target.value)} />
      </div>
      <p id={`${field}-help`} className="text-muted-foreground">Type it the way you would say it. You get a few notes, not a score.</p>
      <button type="button" className="button-secondary" disabled={busy || !text} onClick={() => void ask()}>{busy ? "Reading your answer…" : saved?.feedback && !changed ? "Get new feedback" : "Get feedback"}</button>
      <div aria-live="polite" className="space-y-3">
        {busy ? <p className="text-muted-foreground">This can take up to a minute.</p> : null}
        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-[hsl(var(--danger))]">
            <span>{error}</span>
            <button type="button" className="button-secondary min-h-11" disabled={busy || !text} onClick={() => void ask()}>Try again</button>
          </div>
        ) : null}
        {!busy && saved?.feedback ? <>{changed ? <p className="text-muted-foreground">These notes are about your last answer.</p> : null}<FeedbackView feedback={saved.feedback} /></> : null}
      </div>
    </div>
  );
}
