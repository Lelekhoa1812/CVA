/** Calendar files and links. Needs TEST_MONGO_URI for the owner check. Run with node -r tsconfig-paths/register -r sucrase/register/ts */
import assert from "node:assert/strict";
import { buildIcs, calendarEvent, foldLine, googleCalendarUrl, outlookCalendarUrl } from "../../src/lib/jobs/calendar";
import { runAll, setup } from "./harness";

const job = { _id: "65f000000000000000000001", title: "Engineer; Data, AI \\ ML\nBEGIN:VEVENT", company: "Müller & Søn 🚀 Pty Ltd, a company with quite a long registered name", notes: "SECRET", listingUrl: "https://secret.example/1", track: { followUpOn: "2026-12-31", interviewAt: "2027-01-15T14:30:00+11:00", updatedAt: "2026-12-20T00:00:00Z", notes: "SECRET" } };
const now = new Date("2026-12-23T01:02:03Z");
const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const field = (ics: string, name: string) => unfold(ics).split("\r\n").find((line) => line.startsWith(name));

async function main() {
  const t = await setup("b_calendar_tests");
  const route = await import("../../src/app/api/jobs/[id]/calendar/route");
  const one = await import("../../src/app/api/jobs/[id]/route");
  const tracker = await import("../../src/lib/jobs/tracker");
  const [ann, bob] = [await t.person("ann"), await t.person("bob")];
  const made = (await tracker.trackJob(ann.id, { title: "Engineer", company: "Acme", url: "https://acme.example/jobs/1" })).job!;
  const id = String(made._id);
  const patch = (body: unknown, who = ann) => t.call(one.PATCH, who, { id, body, method: "PATCH" });

  await runAll([
    ["text is escaped, so a title cannot add lines to the file", () => {
      const ics = buildIcs(calendarEvent(job, "interview")!, now);
      assert.equal(field(ics, "SUMMARY"), "SUMMARY:Interview: Engineer\\; Data\\, AI \\\\ ML\\nBEGIN:VEVENT at Müller & Søn 🚀 Pty Ltd\\, a company with quite a long registered name");
      assert.equal(ics.match(/^BEGIN:VEVENT/gm)?.length, 1);
    }],
    ["lines are at most 75 octets, end in CRLF, and never split a character", () => {
      const ics = buildIcs(calendarEvent(job, "interview")!, now);
      for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
      assert.doesNotMatch(ics.replace(/\r\n/g, ""), /[\r\n]/);
      const long = "é🚀x".repeat(60);
      const folded = foldLine(long);
      assert.equal(folded.replace(/\r\n /g, ""), long);
      for (const line of folded.split("\r\n")) { assert.ok(Buffer.byteLength(line) <= 75); assert.equal(Buffer.from(line).toString(), line); }
      assert.equal(foldLine("a".repeat(75)), "a".repeat(75));
      assert.equal(foldLine("a".repeat(76)), `${"a".repeat(75)}\r\n a`);
    }],
    ["an interview is an hour from the exact moment, in UTC, whatever offset it was given in", () => {
      const ics = buildIcs(calendarEvent(job, "interview")!, now);
      assert.equal(field(ics, "DTSTART"), "DTSTART:20270115T033000Z");
      assert.equal(field(ics, "DTEND"), "DTEND:20270115T043000Z");
      assert.equal(field(ics, "DTSTAMP"), "DTSTAMP:20261223T010203Z");
      assert.deepEqual(ics.match(/TRIGGER:.*/g)?.map((line) => line.trim()), ["TRIGGER:-P1D", "TRIGGER:-PT1H"]);
    }],
    ["a follow-up is a whole day, and ends the next day even across a year", () => {
      const ics = buildIcs(calendarEvent(job, "follow-up")!, now);
      assert.equal(field(ics, "DTSTART"), "DTSTART;VALUE=DATE:20261231");
      assert.equal(field(ics, "DTEND"), "DTEND;VALUE=DATE:20270101");
      assert.match(ics, /BEGIN:VALARM\r\nACTION:DISPLAY\r\n[\s\S]*TRIGGER:PT9H\r\nEND:VALARM/);
    }],
    ["the UID stays the same when the date moves, and the number goes up", () => {
      const moved = { ...job, track: { ...job.track, interviewAt: "2027-02-01T00:00:00Z", updatedAt: "2026-12-21T00:00:00Z" } };
      const [first, second] = [buildIcs(calendarEvent(job, "interview")!, now), buildIcs(calendarEvent(moved, "interview")!, now)];
      assert.equal(field(first, "UID"), field(second, "UID"));
      assert.notEqual(field(first, "UID"), field(buildIcs(calendarEvent(job, "follow-up")!, now), "UID"));
      const sequence = (ics: string) => Number(field(ics, "SEQUENCE")!.split(":")[1]);
      assert.ok(sequence(second) > sequence(first) && sequence(second) < 2 ** 31);
      // A cancellation of the old time, made after the move, must cancel the old entry without outranking the new one.
      const cancel = sequence(buildIcs({ ...calendarEvent(moved, "interview")!, start: calendarEvent(job, "interview")!.start }, now, true));
      assert.ok(cancel >= sequence(first) && cancel < sequence(second), `${sequence(first)} <= ${cancel} < ${sequence(second)}`);
    }],
    ["outside links hold the title, company and date only", () => {
      for (const kind of ["interview", "follow-up"] as const) {
        const event = calendarEvent({ ...job, title: "A + B & C", company: "Acme" }, kind)!;
        const google = new URL(googleCalendarUrl(event));
        const outlook = new URL(outlookCalendarUrl(event));
        assert.deepEqual([...google.searchParams.keys()].sort(), ["action", "dates", "text"]);
        assert.deepEqual([...outlook.searchParams.keys()].sort(), [...(kind === "interview" ? [] : ["allday"]), "enddt", "path", "rru", "startdt", "subject"]);
        assert.equal(google.searchParams.get("text"), outlook.searchParams.get("subject"));
        assert.match(google.searchParams.get("text")!, /^(Interview|Follow up): A \+ B & C at Acme$/);
        assert.doesNotMatch(google.href + outlook.href, /SECRET|secret|65f0|\+/);
        assert.equal(google.searchParams.get("dates"), kind === "interview" ? "20270115T033000Z/20270115T043000Z" : "20261231/20270101");
      }
    }],
    ["an interview date needs a time zone and must be near, and it moves the job to Interview", async () => {
      for (const interviewAt of ["2027-01-15T14:30", "2027-01-15", "soon", "1999-01-01T00:00:00Z", 5]) {
        const refused = await patch({ interviewAt });
        assert.equal(refused.status, 400, String(interviewAt));
        assert.match(refused.json.error, /interview date and time/);
      }
      const at = new Date(Date.now() + 5 * 86_400_000);
      const saved = await patch({ interviewAt: at.toISOString() });
      assert.equal(saved.status, 200);
      assert.equal(saved.json.job.track.stage, "interview");
      assert.equal(new Date(saved.json.job.track.interviewAt).getTime(), at.getTime());
      assert.equal((await patch({ interviewAt: at.toISOString() }, bob)).status, 404);
    }],
    ["only the owner can download the file", async () => {
      await patch({ followUpOn: "2027-03-01" });
      const mine = await t.call(route.GET, ann, { id, query: "?event=interview" });
      assert.equal(mine.status, 200);
      assert.match(mine.headers.get("content-type")!, /^text\/calendar/);
      assert.equal(mine.headers.get("content-disposition"), 'attachment; filename="interview-engineer-acme.ics"');
      assert.match(mine.raw, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
      assert.equal((await t.call(route.GET, bob, { id, query: "?event=interview" })).status, 404);
      assert.equal((await t.call(route.GET, null, { id, query: "?event=interview" })).status, 401);
      assert.equal((await t.call(route.GET, ann, { id, query: "?event=other" })).status, 400);
      assert.equal((await t.call(route.GET, ann, { id, query: "?event=follow-up" })).status, 200);
      await patch({ interviewAt: null });
      assert.equal((await t.call(route.GET, ann, { id, query: "?event=interview" })).status, 404);
    }],
    ["moving or clearing a date keeps the earlier one for a cancellation file, and only the owner gets it", async () => {
      const second = (await tracker.trackJob(ann.id, { title: "Analyst", company: "Beta", url: "https://beta.example/jobs/2" })).job!;
      const other = String(second._id);
      const send = (body: unknown) => t.call(one.PATCH, ann, { id: other, body, method: "PATCH" });
      const file = (query: string, who: typeof ann | null = ann) => t.call(route.GET, who, { id: other, query });
      const first = new Date(Date.now() + 5 * 86_400_000).toISOString();
      const later = new Date(Date.now() + 6 * 86_400_000).toISOString();
      assert.equal((await send({ interviewAt: first })).status, 200);
      assert.equal((await file("?event=interview&cancel=1")).status, 404);
      assert.equal((await send({ interviewAt: later })).status, 200);
      const cancel = await file("?event=interview&cancel=1");
      assert.equal(cancel.status, 200);
      assert.match(cancel.raw, /METHOD:CANCEL\r\n/);
      assert.match(cancel.raw, /STATUS:CANCELLED/);
      assert.equal(cancel.headers.get("content-disposition"), 'attachment; filename="cancel-interview-analyst-beta.ics"');
      assert.equal(cancel.raw.match(/DTSTART:(\d{8}T\d{6}Z)/)?.[1], first.replace(/[-:]/g, "").slice(0, 15) + "Z");
      assert.match((await file("?event=interview")).raw, /METHOD:PUBLISH/);
      assert.equal((await file("?event=interview&cancel=1", bob)).status, 404);
      assert.equal((await send({ interviewAt: null })).status, 200);
      assert.equal((await file("?event=interview")).status, 404);
      assert.equal((await file("?event=interview&cancel=1")).status, 200);
      assert.equal((await send({ followUpOn: "2027-04-01" })).status, 200);
      assert.equal((await send({ followUpOn: "2027-04-02" })).status, 200);
      assert.match((await file("?event=follow-up&cancel=1")).raw, /DTSTART;VALUE=DATE:20270401/);
      assert.equal((await send({ stage: "rejected" })).status, 200);
      assert.equal((await file("?event=follow-up")).status, 404);
      assert.match((await file("?event=follow-up&cancel=1")).raw, /DTSTART;VALUE=DATE:20270402/);
    }],
    ["a cancellation names the earlier time and keeps the UID, numbered under the new entry", () => {
      const moved = { ...job, track: { ...job.track, calendarBefore: { interviewAt: new Date("2027-01-15T03:30:00Z") }, interviewAt: "2027-02-01T00:00:00Z", updatedAt: "2026-12-21T00:00:00Z" } };
      const current = buildIcs(calendarEvent(moved, "interview")!, now);
      const cancel = buildIcs(calendarEvent(moved, "interview", "before")!, now, true);
      const sequence = (ics: string) => Number(field(ics, "SEQUENCE")!.split(":")[1]);
      assert.equal(field(cancel, "METHOD"), "METHOD:CANCEL");
      assert.equal(field(cancel, "STATUS"), "STATUS:CANCELLED");
      assert.equal(field(cancel, "UID"), field(current, "UID"));
      assert.equal(field(cancel, "DTSTART"), "DTSTART:20270115T033000Z");
      assert.equal(field(cancel, "DTEND"), "DTEND:20270115T043000Z");
      assert.ok(sequence(cancel) < sequence(current));
      assert.doesNotMatch(cancel, /VALARM/);
      for (const line of cancel.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
      assert.equal(field(current, "METHOD"), "METHOD:PUBLISH");
      assert.equal(field(current, "STATUS"), undefined);
    }],
    ["a cleared follow-up cancels the day it was on, and nothing is cancelled without an earlier date", () => {
      const cleared = { ...job, track: { ...job.track, followUpOn: null, calendarBefore: { followUpOn: "2026-12-31" }, updatedAt: "2026-12-21T00:00:00Z" } };
      assert.equal(calendarEvent(cleared, "follow-up"), null);
      const cancel = buildIcs(calendarEvent(cleared, "follow-up", "before")!, now, true);
      assert.equal(field(cancel, "DTSTART"), "DTSTART;VALUE=DATE:20261231");
      assert.equal(field(cancel, "METHOD"), "METHOD:CANCEL");
      assert.equal(calendarEvent(job, "follow-up", "before"), null);
      assert.equal(calendarEvent({ ...job, track: { ...job.track, calendarBefore: { interviewAt: null } } }, "interview", "before"), null);
    }],
    ["the calendar links never carry a cancellation", () => {
      const event = calendarEvent({ ...job, track: { ...job.track, calendarBefore: { followUpOn: "2026-12-30" } } }, "follow-up", "before")!;
      assert.doesNotMatch(googleCalendarUrl(event) + outlookCalendarUrl(event), /CANCEL|cancel/);
    }],
  ], t.finish);
}
void main();
