"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import ModuleShell from "@/components/ui/ModuleShell";
import { Problem, Skeleton } from "@/components/jobs/shared";
import DownloadButton from "@/components/ui/DownloadButton";
import { api, messageOf, useApi } from "@/lib/client";
import { clearDrafts } from "@/lib/drafts";
import { buildApiUrl } from "@/lib/api";
import { readMoney } from "@/lib/money";

type Answer = { _id: string; questionPattern: string; answer: string };
type Note = { ok: boolean; text: string } | null;
const Status = ({ note }: { note: Note }) => (note ? <p role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-[hsl(var(--success))]" : "text-[hsl(var(--danger))]"}`}>{note.text}</p> : null);

function Section({ title, about, children }: { title: string; about: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-4 py-8 first:pt-0 md:grid-cols-[16rem_minmax(0,1fr)] md:gap-10">
      <div><h2 className="text-lg font-semibold">{title}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{about}</p></div>
      <div className="min-w-0 max-w-2xl space-y-4">{children}</div>
    </section>
  );
}

type Preferences = { jobTitles: string[]; preferredLocations: string[]; avoidLocations: string[]; remoteOnly: boolean; salaryFloor: number; targetMin: number; targetMax: number; currency: string };
const split = (value: string) => value.split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);
function JobPreferences() {
  const { data, error, reload, loading } = useApi<{ preferences: Preferences }>("/api/account/preferences");
  if (error) return <Problem message={error} onRetry={reload} />;
  if (loading || !data) return <div className="min-h-[34rem] sm:min-h-[25rem]"><Skeleton rows={5} /></div>;
  return <PreferencesForm initial={data.preferences} />;
}
function PreferencesForm({ initial }: { initial: Preferences }) {
  const [form, setForm] = useState({ jobTitles: initial.jobTitles.join(", "), preferredLocations: initial.preferredLocations.join(", "), avoidLocations: initial.avoidLocations.join(", "), salaryFloor: initial.salaryFloor ? initial.salaryFloor.toLocaleString("en-AU") : "", targetMin: initial.targetMin ? initial.targetMin.toLocaleString("en-AU") : "", targetMax: initial.targetMax ? initial.targetMax.toLocaleString("en-AU") : "" });
  const [remoteOnly, setRemoteOnly] = useState(initial.remoteOnly);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  // Examples sit under the field as helper text, not as placeholders, so an empty box never looks like a saved answer.
  const text = (key: keyof typeof form, label: string, example?: string) => <label className="field"><span>{label}</span><input className="input-premium" value={form[key]} onChange={(event) => { setNote(null); setForm({ ...form, [key]: event.target.value }); }} />{example ? <small className="text-muted-foreground text-xs leading-5">Nothing set yet. For example: {example}</small> : null}</label>;
  async function save(event: FormEvent) {
    event.preventDefault();
    const money = { salaryFloor: readMoney(form.salaryFloor), targetMin: readMoney(form.targetMin), targetMax: readMoney(form.targetMax) };
    if (Object.values(money).some(Number.isNaN)) return setNote({ ok: false, text: "Write salaries as numbers, such as 160,000 or 160k." });
    setBusy(true);
    try {
      await api("/api/account/preferences", { method: "PUT", body: { jobTitles: split(form.jobTitles), preferredLocations: split(form.preferredLocations), avoidLocations: split(form.avoidLocations), remoteOnly, ...money } });
      setNote({ ok: true, text: "Preferences saved." });
    } catch (reason) {
      setNote({ ok: false, text: messageOf(reason) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-4">
      {text("jobTitles", "Roles you want", "Software Engineer, Platform Engineer")}
      <div className="grid gap-4 sm:grid-cols-2">{text("preferredLocations", "Places you want", "Sydney, Melbourne")}{text("avoidLocations", "Places to avoid")}</div>
      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))]">{text("salaryFloor", `Lowest salary (${initial.currency})`, "120,000")}{text("targetMin", "Aim for, from", "140,000")}{text("targetMax", "Aim for, to", "170,000")}</div>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={remoteOnly} onChange={(event) => setRemoteOnly(event.target.checked)} /> Remote roles only</label>
      <button className="button-primary" disabled={busy}>{busy ? "Saving…" : "Save preferences"}</button>
      <Status note={note} />
      {note && !note.ok ? <button type="submit" className="button-secondary min-h-11" disabled={busy}>Try again</button> : null}
    </form>
  );
}

function Password() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await api("/api/account/password", { body: { current, next } });
      setCurrent("");
      setNext("");
      setNote({ ok: true, text: "Password changed. Your other devices have been signed out." });
    } catch (reason) {
      setNote({ ok: false, text: messageOf(reason) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" required className="input-premium" value={current} onChange={(event) => setCurrent(event.target.value)} /></label>
      <label className="field"><span>New password, at least 8 characters</span><input type="password" autoComplete="new-password" required minLength={8} className="input-premium" value={next} onChange={(event) => setNext(event.target.value)} /></label>
      <button className="button-primary" disabled={busy}>{busy ? "Changing…" : "Change password"}</button>
      <Status note={note} />
      {note && !note.ok ? <button type="submit" className="button-secondary min-h-11" disabled={busy}>Try again</button> : null}
    </form>
  );
}

function Answers() {
  const { data, setData, error, reload, loading } = useApi<{ answers: Answer[] }>("/api/account/answers");
  const [editing, setEditing] = useState<Answer | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [retryAct, setRetryAct] = useState<(() => void) | null>(null);
  if (error) return <Problem message={error} onRetry={reload} />;
  if (loading || !data) return <Skeleton rows={2} />;
  if (!data.answers.length) return <div className="space-y-3"><p className="text-sm leading-6 text-muted-foreground">Nothing remembered yet. When you answer a form question in Auto Apply, it can be kept here and used again.</p><Link href="/auto-apply" className="button-secondary inline-flex min-h-11">Open Auto Apply</Link></div>;
  async function act(task: () => Promise<unknown>, answers: Answer[], text: string) {
    setNote(null);
    setRetryAct(null);
    try {
      await task();
      setData({ answers });
      setEditing(null);
      setNote({ ok: true, text });
    } catch (reason) {
      setNote({ ok: false, text: messageOf(reason) });
      setRetryAct(() => () => void act(task, answers, text));
    }
  }
  return (
    <>
      <ul className="panel divide-y divide-border">
        {data.answers.map((item) => (
          <li key={item._id} className="p-4 text-sm leading-6">
            <p className="break-words font-medium">{item.questionPattern}</p>
            {editing?._id === item._id ? (
              <div className="mt-2 space-y-2"><textarea aria-label={`Answer to ${item.questionPattern}`} autoFocus className="textarea-premium !min-h-24" value={editing.answer} onChange={(event) => setEditing({ ...editing, answer: event.target.value })} /><div className="flex gap-2"><button type="button" className="button-primary" disabled={!editing.answer.trim()} onClick={() => void act(() => api("/api/account/answers", { method: "PATCH", body: { id: item._id, answer: editing.answer } }), data.answers.map((entry) => (entry._id === item._id ? editing : entry)), "Answer saved.")}>Save</button><button type="button" className="button-secondary" onClick={() => setEditing(null)}>Cancel</button></div></div>
            ) : (
              <div className="mt-1 flex flex-wrap items-start justify-between gap-2"><p className="min-w-0 flex-1 whitespace-pre-line break-words text-muted-foreground">{item.answer}</p><div className="flex"><button type="button" className="button-quiet" aria-label={`Edit answer to ${item.questionPattern}`} onClick={() => setEditing(item)}>Edit</button><button type="button" className="button-quiet" aria-label={`Forget answer to ${item.questionPattern}`} onClick={() => void act(() => api(`/api/account/answers?id=${item._id}`, { method: "DELETE" }), data.answers.filter((entry) => entry._id !== item._id), "Answer forgotten.")}>Forget</button></div></div>
            )}
          </li>
        ))}
      </ul>
      <Status note={note} />
      {note && !note.ok && retryAct ? <button type="button" className="button-secondary min-h-11" onClick={() => retryAct()}>Try again</button> : null}
    </>
  );
}

export default function SettingsPage() {
  const me = useApi<{ username: string }>("/api/account");
  const [signOut, setSignOut] = useState<Note>(null);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  // Closing the panel returns focus to the button that opened it, once that button is back on the page.
  useEffect(() => {
    if (!deleting && returnFocus.current) {
      returnFocus.current = false;
      deleteButton.current?.focus();
    }
  }, [deleting]);
  function cancelDelete() {
    returnFocus.current = true;
    setDeleting(false);
  }
  async function remove(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await api("/api/account", { method: "DELETE", body: { password, confirm } });
      try { clearDrafts(); } catch { /* storage can be blocked */ }
      window.location.replace(buildApiUrl("/login"));
    } catch (reason) {
      setNote({ ok: false, text: messageOf(reason) });
      setBusy(false);
    }
  }
  return (
    <ModuleShell title="Settings" description={me.data ? `Signed in as ${me.data.username}.` : undefined}>
      {me.error ? <Problem message={me.error} onRetry={me.reload} /> : null}
      <div className="divide-y divide-border">
        <Section title="Job preferences" about="Used to judge how well a job fits you."><JobPreferences /></Section>
        <Section title="Password" about="Changing it signs out every other device."><Password /></Section>
        <Section title="Other devices" about="Use this if you signed in on a shared computer.">
          <button type="button" className="button-secondary" onClick={() => void api("/api/account/sessions", { method: "DELETE" }).then(() => setSignOut({ ok: true, text: "Every other device has been signed out." }), (reason) => setSignOut({ ok: false, text: messageOf(reason) }))}>Sign out everywhere else</button>
          <Status note={signOut} />
          {signOut && !signOut.ok ? <button type="button" className="button-secondary min-h-11" onClick={() => void api("/api/account/sessions", { method: "DELETE" }).then(() => setSignOut({ ok: true, text: "Every other device has been signed out." }), (reason) => setSignOut({ ok: false, text: messageOf(reason) }))}>Try again</button> : null}
        </Section>
        <Section title="Remembered answers" about="Auto Apply reuses these when a form asks the same question."><Answers /></Section>
        <Section title="Your data" about="A file with your profile, jobs, applications and answers.">
          <DownloadButton href={buildApiUrl("/api/account/export")} filename="cv-assistant-data.json" className="button-secondary" fallback="Your data could not be downloaded. Try again.">Download my data</DownloadButton>
        </Section>
        <Section title="Delete account" about="Removes your profile, jobs, documents and applications for good.">
          {!deleting ? <button ref={deleteButton} type="button" className="button-danger" onClick={() => setDeleting(true)}>Delete my account</button> : (
            <form onSubmit={remove} aria-label="Confirm account deletion" className="panel space-y-4 p-4" onKeyDown={(event) => { if (event.key === "Escape") cancelDelete(); }}>
              <p className="text-sm leading-6">This cannot be undone. You may want to <DownloadButton href={buildApiUrl("/api/account/export")} filename="cv-assistant-data.json" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4" fallback="Your data could not be downloaded. Try again.">download your data</DownloadButton> first.</p>
              <label className="field"><span>Your password</span><input autoFocus type="password" autoComplete="current-password" required className="input-premium" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
              <label className="field"><span>Type your username{me.data ? `, ${me.data.username},` : ""} to confirm</span><input required autoComplete="off" className="input-premium" value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
              <div className="flex flex-wrap gap-2"><button className="button-danger" disabled={busy || confirm !== me.data?.username}>{busy ? "Deleting…" : "Delete everything"}</button><button type="button" className="button-secondary" onClick={cancelDelete}>Keep my account</button></div>
              <Status note={note} />
              {note && !note.ok ? <button type="submit" className="button-secondary min-h-11" disabled={busy}>Try again</button> : null}
            </form>
          )}
        </Section>
      </div>
    </ModuleShell>
  );
}
