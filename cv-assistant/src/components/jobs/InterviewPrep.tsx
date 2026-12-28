"use client";
import { useState } from "react";
import InterviewPractice, { type Practice } from "@/components/jobs/InterviewPractice";
import { api, messageOf } from "@/lib/client";
import { useAutosave } from "@/lib/unsaved";

type Question = { id: string; question: string; why: string; kind: string; sourceLabels: string[]; situation: string; task: string; action: string; result: string; gap: string; notes: string; practice?: Practice };
export type Prep = { questions: Question[]; askThem: string[]; updatedAt: string };
const STAR = [["Situation", "situation"], ["Task", "task"], ["Action", "action"], ["Result", "result"]] as const;

function PrepQuestion({ jobId, item, onPractice }: { jobId: string; item: Question; onPractice: (practice: Practice) => void }) {
  const [notes, setNotes] = useState(item.notes || "");
  const [state, setState] = useState("");
  const [retrySave, setRetrySave] = useState(false);
  async function save(text = notes) {
    if (text === (item.notes || "")) return;
    setNotes(text);
    setState("Saving…");
    setRetrySave(false);
    try {
      await api(`/api/jobs/${jobId}/interview`, { method: "PATCH", body: { questionId: item.id, notes: text } });
      item.notes = text;
      setState("Saved");
    } catch (reason) {
      setRetrySave(true);
      setState(messageOf(reason));
    }
  }
  useAutosave(notes, item.notes || "", (text) => void save(text), { path: `/api/jobs/${jobId}/interview`, body: (text) => ({ questionId: item.id, notes: text }) });
  return (
    <li className="py-1">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-sm font-semibold leading-6"><span aria-hidden="true" className="mt-1.5 h-0 w-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-current transition-transform group-open:rotate-90" />{item.question}</summary>
        <div className="space-y-3 pb-4 pl-5 text-sm leading-6">
          {item.why ? <p className="text-muted-foreground">{item.why}</p> : null}
          {STAR.some(([, key]) => item[key]) ? (
            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
              {STAR.filter(([, key]) => item[key]).map(([label, key]) => <div key={key} className="contents"><dt className="font-medium text-muted-foreground">{label}</dt><dd>{item[key]}</dd></div>)}
            </dl>
          ) : null}
          {item.sourceLabels?.length ? <p className="text-muted-foreground">From your profile: {item.sourceLabels.join("; ")}</p> : null}
          {item.gap ? <p className="text-[hsl(var(--warning))]">{item.gap}</p> : null}
          <label className="field"><span>Your notes {state ? <span role={retrySave ? "alert" : "status"} className="font-normal text-muted-foreground">({state})</span> : null}</span><textarea className="textarea-premium !min-h-20" value={notes} maxLength={4000} onChange={(event) => setNotes(event.target.value)} onBlur={() => void save()} /></label>
          {retrySave ? <button type="button" className="button-secondary min-h-11" onClick={() => void save()}>Try again</button> : null}
          <InterviewPractice jobId={jobId} questionId={item.id} saved={item.practice} onSaved={onPractice} />
        </div>
      </details>
    </li>
  );
}

/** Likely questions for one job, with notes and typed practice answers. `onChange` gets a function, because two answers may come back at the same time. */
export default function InterviewPrep({ jobId, prep, disabled, onChange }: { jobId: string; prep: Prep | null; disabled: boolean; onChange: (change: (current: Prep | null) => Prep | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function write() {
    if (prep && !window.confirm("Write new questions? Your notes and practice answers on the current ones will be replaced.")) return;
    setBusy(true);
    setError("");
    try {
      const { prep: next } = await api<{ prep: Prep }>(`/api/jobs/${jobId}/interview`, { method: "POST", body: {} });
      onChange(() => next);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }
  const keep = (id: string, practice: Practice) => onChange((current) => current && { ...current, questions: current.questions.map((item) => (item.id === id ? { ...item, practice } : item)) });
  return (
    <section className="panel p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Interview preparation</h2>
        <button type="button" className="button-secondary" disabled={disabled || busy} onClick={() => void write()}>{busy ? "Writing questions…" : prep ? "Write new questions" : "Prepare me"}</button>
      </div>
      {busy ? <p role="status" className="mt-2 text-sm text-muted-foreground">This usually takes one to two minutes.</p> : null}
      {prep ? (
        <>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">Open a question, type your answer and get feedback on it.</p>
          <ol className="mt-3 divide-y divide-border">{prep.questions.map((item) => <PrepQuestion key={`${prep.updatedAt}-${item.id}`} jobId={jobId} item={item} onPractice={(practice) => keep(item.id, practice)} />)}</ol>
          {prep.askThem.length ? <><h3 className="mt-5 text-sm font-semibold">Questions to ask them</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">{prep.askThem.map((item) => <li key={item}>{item}</li>)}</ul></> : null}
        </>
      ) : <p className="mt-1 text-sm leading-6 text-muted-foreground">Likely questions for this role, with answers outlined from your own experience.</p>}
      {error ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[hsl(var(--danger))]">
          <span>{error}</span>
          <button type="button" className="button-secondary min-h-11" disabled={disabled || busy} onClick={() => void write()}>Try again</button>
        </div>
      ) : null}
    </section>
  );
}
