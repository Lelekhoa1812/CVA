"use client";

import { useCallback, useEffect, useState } from "react";
import type { OpenQuestionGroup } from "@/lib/auto-apply/inbox";
import { autoApplyApi } from "./api";
import { Chip, Spinner } from "./ui";
import type { AutoApplyController } from "./useAutoApply";

function GroupCard({ group, c, onAnswered }: { group: OpenQuestionGroup; c: AutoApplyController; onAnswered: () => Promise<void> }) {
  const [value, setValue] = useState("");
  const [remember, setRemember] = useState(group.rememberDefault);
  const busyKey = `oq:${group.key}`;
  // A group key holds colons and spaces, which an element id cannot.
  const inputId = `oq-${group.key.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}`;
  const busy = Boolean(c.busy[busyKey]);
  const companies = [...new Set(group.items.map((item) => item.company))];
  // A yes/no declaration may carry no option list of its own; it is still answered with a choice.
  const choices = group.options.length ? group.options : group.type === "boolean" ? ["Yes", "No"] : [];

  // A few short choices are buttons: one press answers. A longer list stays a menu, where a press of an arrow key must not send anything.
  const few = choices.length > 0 && choices.length <= 4 && choices.every((choice) => choice.length <= 32);

  async function submit(answer = value) {
    if (!answer.trim() || !c.activeId) return;
    setValue(answer);
    await c.act(busyKey, async () => {
      const result = await autoApplyApi.answerOpenQuestion(c.activeId!, { key: group.key, value: answer, remember: remember || group.mustRemember });
      c.notify(result.stillOpen ? "info" : "success", result.stillOpen ? `Filled ${result.filled}. ${result.stillOpen} form${result.stillOpen === 1 ? "" : "s"} word the choices differently: answer ${result.stillOpen === 1 ? "it" : "them"} in the application.` : `Filled ${result.filled} application${result.filled === 1 ? "" : "s"}.`);
      setValue("");
      await onAnswered();
    });
  }

  return (
    <li className="surface-subtle space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-foreground min-w-0 break-words text-sm font-semibold leading-snug">{group.label}</p>
        <Chip tone="info">Fills {group.items.length} application{group.items.length === 1 ? "" : "s"}</Chip>
      </div>
      <p className="text-muted-foreground text-xs leading-5">{companies.slice(0, 4).join(", ")}{companies.length > 4 ? ` and ${companies.length - 4} more` : ""}{group.note ? ` · ${group.note}` : ""}</p>
      <label className="text-muted-foreground flex min-h-11 items-center gap-2 text-xs">
        <input type="checkbox" checked={remember || group.mustRemember} disabled={group.mustRemember} onChange={(event) => setRemember(event.target.checked)} className="h-4 w-4" />
        Remember this answer for future applications
      </label>
      {few ? (
        <div role="group" aria-label={`Answer for ${group.label}`} className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <button key={choice} type="button" className="button-secondary min-h-11" disabled={busy} onClick={() => void submit(choice)}>
              {busy && value === choice ? <Spinner /> : null}{choice}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <label className="sr-only" htmlFor={inputId}>Answer for {group.label}</label>
            {choices.length ? (
              <select id={inputId} value={value} onChange={(event) => setValue(event.target.value)} className="input-premium min-h-11 w-full">
                <option value="">Choose…</option>
                {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
              </select>
            ) : (
              <input id={inputId} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Your answer" className="input-premium min-h-11 w-full" />
            )}
          </div>
          <button type="button" className="button-primary min-h-11" disabled={!value.trim() || busy} onClick={() => void submit()}>
            {busy ? <Spinner /> : null}Apply to {group.items.length}
          </button>
        </div>
      )}
    </li>
  );
}

/** Questions that several applications are waiting on, answered once. Hidden when nothing is waiting. */
export default function OpenQuestions({ c }: { c: AutoApplyController }) {
  const [groups, setGroups] = useState<OpenQuestionGroup[]>([]);
  const [error, setError] = useState("");
  // Applications waiting in review, and those the agent stopped on a question the draft did not have.
  const waiting = (c.data?.counts?.needs_input || 0) + (c.data?.jobs || []).filter((job) => job.agent?.status === "blocked").length;
  const load = useCallback(async () => {
    if (!c.activeId) return;
    try {
      setError("");
      setGroups((await autoApplyApi.openQuestions(c.activeId)).groups);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The waiting questions could not be loaded.");
    }
  }, [c.activeId]);

  useEffect(() => {
    if (!waiting) { setGroups([]); setError(""); }
    else void load();
  }, [waiting, load]);

  if (error) return (
    <section aria-labelledby="open-questions" className="space-y-3">
      <h3 id="open-questions" className="text-foreground text-base font-semibold">Answer once, apply to all</h3>
      <div role="alert" className="surface-subtle flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm leading-6">
        <p>{error}</p>
        <button type="button" className="button-secondary min-h-11" onClick={() => void load()}>Try again</button>
      </div>
    </section>
  );
  if (!groups.length) return null;
  const jobIds = new Set(groups.flatMap((group) => group.items.map((item) => item.jobId)));
  return (
    <section aria-labelledby="open-questions" className="space-y-3">
      <div>
        <h3 id="open-questions" className="text-foreground text-base font-semibold">Answer once, apply to all</h3>
        <p className="text-muted-foreground text-sm leading-6">{groups.length} question{groups.length === 1 ? " is" : "s are"} holding up {jobIds.size} application{jobIds.size === 1 ? "" : "s"}. One answer fills every application that asks it.</p>
      </div>
      <ul className="grid gap-3 lg:grid-cols-2">
        {groups.map((group) => <GroupCard key={group.key} group={group} c={c} onAnswered={load} />)}
      </ul>
    </section>
  );
}
