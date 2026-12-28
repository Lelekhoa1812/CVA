"use client";
import { useRef, useState } from "react";
import type { TrackedJob } from "@/components/jobs/shared";
import DownloadButton from "@/components/ui/DownloadButton";
import { buildApiUrl } from "@/lib/api";
import { calendarEvent, googleCalendarUrl, outlookCalendarUrl, type CalendarKind } from "@/lib/jobs/calendar";

/** Puts a date in the person's own calendar. The two web links carry the job title, the company and the date, and nothing else. */
export function CalendarLinks({ job, kind }: { job: TrackedJob; kind: CalendarKind }) {
  const event = calendarEvent(job, kind);
  if (!event) return null;
  const outside = [["Google Calendar", googleCalendarUrl(event)], ["Outlook", outlookCalendarUrl(event)]];
  return (
    <div role="group" aria-label={kind === "interview" ? "Add the interview to a calendar" : "Add the follow-up to a calendar"}>
      <p className="text-sm text-muted-foreground">Add to a calendar</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {outside.map(([label, href]) => <a key={label} href={href} target="_blank" rel="noreferrer" className="button-secondary !px-3">{label}<span className="sr-only"> (opens in a new tab)</span></a>)}
        <DownloadButton href={buildApiUrl(`/api/jobs/${job._id}/calendar?event=${kind}`)} className="button-secondary !px-3" fallback="The calendar file could not be downloaded. Try again.">Other (file)</DownloadButton>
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
      {stored && value === stored ? <CalendarLinks job={job} kind="interview" /> : null}
    </div>
  );
}
