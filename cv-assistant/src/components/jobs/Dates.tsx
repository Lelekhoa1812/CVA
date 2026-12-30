"use client";
import { useRef, useState } from "react";
import type { TrackedJob } from "@/components/jobs/shared";
import DownloadButton from "@/components/ui/DownloadButton";
import { buildApiUrl } from "@/lib/api";
import { calendarEvent, googleCalendarUrl, outlookCalendarUrl, type CalendarKind } from "@/lib/jobs/calendar";

/** Puts a date in the person's own calendar. The two web links carry the job title, the company and the date, and nothing else.
 * When the date was moved or cleared, a file cancels the earlier time, for an entry that may already be in a calendar. */
export function CalendarLinks({ job, kind }: { job: TrackedJob; kind: CalendarKind }) {
  const event = calendarEvent(job, kind);
  const earlier = calendarEvent(job, kind, "before");
  if (!event && !earlier) return null;
  const outside = event ? [["Google Calendar", googleCalendarUrl(event)], ["Outlook", outlookCalendarUrl(event)]] : [];
  const file = `/api/jobs/${job._id}/calendar?event=${kind}`;
  return (
    <div role="group" aria-label={kind === "interview" ? "Add the interview to a calendar" : "Add the follow-up to a calendar"}>
      <p className="text-sm text-muted-foreground">Add to a calendar</p>
      {event ? <p className="mt-1 text-sm text-muted-foreground">Each click adds a new event, so delete the old one if the time changed.</p> : null}
      <div className="mt-1 flex flex-wrap gap-2">
        {outside.map(([label, href]) => <a key={label} href={href} target="_blank" rel="noreferrer" className="button-secondary !px-3">{label}<span className="sr-only"> (opens in a new tab)</span></a>)}
        {event ? <DownloadButton href={buildApiUrl(file)} className="button-secondary !px-3" fallback="The calendar file could not be downloaded. Try again.">Other (file)</DownloadButton> : null}
        {earlier ? <DownloadButton href={buildApiUrl(`${file}&cancel=1`)} className="button-secondary !px-3" fallback="The cancellation file could not be downloaded. Try again.">Cancel the earlier time (file)</DownloadButton> : null}
      </div>
    </div>
  );
}

const two = (value: number) => String(value).padStart(2, "0");
/** What a datetime-local box holds: the reader's own clock. */
const toInput = (value?: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
};

/** Saved with a button: a date box reports every part as it is typed, and half a date must not move the job to Interview. */
export function InterviewDate({ job, busy, onSave }: { job: TrackedJob; busy: boolean; onSave: (value: string | null) => void }) {
  const stored = toInput(job.track?.interviewAt);
  const [value, setValue] = useState(stored);
  const [from, setFrom] = useState(stored);
  const box = useRef<HTMLInputElement>(null);
  // The box follows a newly saved date without being rebuilt, so focus stays on it.
  if (from !== stored) { setFrom(stored); setValue(stored); }
  return (
    <div className="space-y-2">
      <label className="field"><span>Interview date and time</span><input ref={box} type="datetime-local" className="input-premium" value={value} onChange={(event) => setValue(event.target.value)} /></label>
      <p className="text-sm text-muted-foreground">In your own time zone.</p>
      {value !== stored ? <button type="button" className="button-secondary w-full" disabled={busy} onClick={() => { box.current?.focus(); onSave(value ? new Date(value).toISOString() : null); }}>{value ? "Save interview" : "Remove interview"}</button> : null}
      {value === stored ? <CalendarLinks job={job} kind="interview" /> : null}
    </div>
  );
}
