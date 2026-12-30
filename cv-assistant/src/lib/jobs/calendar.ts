// Calendar entries for follow-ups and interviews: a file for any calendar app (RFC 5545), and links that open Google Calendar or Outlook with the entry
// filled in. Shared with the page, so it has no server imports. A link is seen by another company, so it carries the job title, the company and the date only.
export const CALENDAR_KINDS = ["follow-up", "interview"] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];
export type CalendarEvent = { uid: string; title: string; /** One whole day, or an hour from an exact moment. */ day?: string; start?: Date; changedAt?: Date };
/** The date each entry had before it was last moved or cleared. Only the one step back is kept, so a cancellation file can name the old time. */
type Before = { interviewAt?: string | Date | null; followUpOn?: string | null };
type Job = { _id: unknown; title?: string | null; company?: string | null; track?: { followUpOn?: string | null; interviewAt?: string | Date | null; updatedAt?: string | Date | null; calendarBefore?: Before | null } | null };

const HOUR = 3_600_000;
/** 20261224T030000Z. Moments are written in UTC, which every calendar turns into the reader's own time, daylight saving included. */
const stamp = (date: Date) => `${date.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
const compact = (day: string) => day.replaceAll("-", "");
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 24 * HOUR).toISOString().slice(0, 10);

/** The date now in force, or with "before" the one it replaced. Null when the job has no such date. */
export function calendarEvent(job: Job, kind: CalendarKind, which: "current" | "before" = "current"): CalendarEvent | null {
  const title = `${kind === "interview" ? "Interview" : "Follow up"}: ${[job.title?.trim() || "Untitled role", job.company?.trim()].filter(Boolean).join(" at ")}`;
  const base = { uid: `${job._id}-${kind}@cv-assistant`, title, changedAt: job.track?.updatedAt ? new Date(job.track.updatedAt) : undefined };
  const before = which === "before";
  if (kind === "follow-up") {
    const day = before ? job.track?.calendarBefore?.followUpOn : job.track?.followUpOn;
    return day ? { ...base, day } : null;
  }
  const at = before ? job.track?.calendarBefore?.interviewAt : job.track?.interviewAt;
  return at ? { ...base, start: new Date(at) } : null;
}

const escapeText = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n").replace(/[\u0000-\u001f\u007f]/g, "");

/** No line may pass 75 octets. The rest continues on a line that starts with a space, and a character is never cut in half. */
export function foldLine(line: string) {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  const lines: string[] = [];
  let current = "";
  for (const character of line) {
    if (bytes(current + character) > 75) {
      lines.push(current);
      current = " ";
    }
    current += character;
  }
  return [...lines, current].join("\r\n");
}

// A cancellation shares the UID. Its number sits just under the current entry's: high enough to cancel the earlier one, and low
// enough that importing the new entry afterwards still replaces it.
export function buildIcs(event: CalendarEvent, now = new Date(), cancel = false) {
  const alarm = (trigger: string) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(event.title)}`, `TRIGGER:${trigger}`, "END:VALARM"];
  const when = event.start
    ? [`DTSTART:${stamp(event.start)}`, `DTEND:${stamp(new Date(event.start.getTime() + HOUR))}`]
    : [`DTSTART;VALUE=DATE:${compact(event.day!)}`, `DTEND;VALUE=DATE:${compact(nextDay(event.day!))}`, "TRANSP:TRANSPARENT"];
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CV Assistant//Job reminders//EN", "CALSCALE:GREGORIAN", `METHOD:${cancel ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT", `UID:${event.uid}`, `DTSTAMP:${stamp(now)}`,
    // The same entry with a higher number replaces the earlier one, so a moved interview does not appear twice.
    `SEQUENCE:${Math.max(0, Math.floor((event.changedAt || now).getTime() / 1000) - 1_700_000_000) - (cancel ? 1 : 0)}`,
    ...when, `SUMMARY:${escapeText(event.title)}`,
    ...(cancel ? ["STATUS:CANCELLED"] : []),
    // A whole day starts at midnight, so its reminder comes at 9 in the morning. A cancellation has no reminder.
    ...(cancel ? [] : event.start ? [...alarm("-P1D"), ...alarm("-PT1H")] : alarm("PT9H")),
    "END:VEVENT", "END:VCALENDAR",
  ].map(foldLine).join("\r\n") + "\r\n";
}

// encodeURIComponent, because Outlook shows the "+" that URLSearchParams writes for a space.
const query = (fields: Record<string, string>) => Object.entries(fields).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");

export function googleCalendarUrl(event: CalendarEvent) {
  const dates = event.start ? `${stamp(event.start)}/${stamp(new Date(event.start.getTime() + HOUR))}` : `${compact(event.day!)}/${compact(nextDay(event.day!))}`;
  return `https://calendar.google.com/calendar/render?${query({ action: "TEMPLATE", text: event.title, dates })}`;
}

export function outlookCalendarUrl(event: CalendarEvent) {
  const when: Record<string, string> = event.start
    ? { startdt: event.start.toISOString(), enddt: new Date(event.start.getTime() + HOUR).toISOString() }
    : { startdt: event.day!, enddt: nextDay(event.day!), allday: "true" };
  return `https://outlook.live.com/calendar/0/deeplink/compose?${query({ path: "/calendar/action/compose", rru: "addevent", subject: event.title, ...when })}`;
}
