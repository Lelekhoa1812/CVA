# My jobs

My jobs follows each role from saved to offer. One page for each job holds its fit, keyword match, interview preparation, notes and dates. The old address `/control-room` redirects to `/jobs`.

![Tracked jobs by stage](../../../imgsrc/jobs/board.png)

## Where things are

| Part | Code |
|---|---|
| Pages | `src/app/jobs/page.tsx`, `src/app/jobs/[id]/page.tsx` |
| Components | `src/components/jobs/` |
| Tracker rules | `src/lib/jobs/tracker.ts` |
| Reading a link | `src/lib/jobs/import-link.ts` |
| Fit check | `src/lib/jobs/fit.ts`, and the [fit pipeline](../career-evaluation-pipeline.md) |
| Keyword match | `src/lib/jobs/ats-report.ts`, `src/lib/career/ats.ts` |
| Interview questions | `src/lib/jobs/interview-prep.ts` |
| Routes | [API reference, Jobs](../api-reference.md#37-jobs) |

## Tracking a job

A job gets here in four ways:

- **Track** on a search result;
- **Add a job** with a link. The advert is read and you check the details before saving. A detail that is not in the advert is left empty;
- **Add a job** with pasted text, or by filling in the form;
- an application that Auto Apply sent, or that you marked as sent.

The same posting is stored once. A job added by link joins its search result, even when the two addresses differ in tracking parts. Tracking a job again does not move it backwards.

| Stage | Effect |
|---|---|
| Saved | None |
| Applied | Stores the date and suggests a follow-up after 7 days |
| Interview | None |
| Offer, Rejected, Withdrawn | Clears the follow-up date |

"Stop tracking" deletes the notes and dates and keeps the search result. The page can also list up to 200 roles that searches found and you did not track.

## One job

![Fit, keyword match, interview preparation and progress](../../../imgsrc/jobs/detail.png)

**Job description.** A search result holds only a short text. The full advert is read once, when something needs it. A description that you pasted is never replaced.

**Is it a good fit?** Compares the advert with your profile and your preferences in Settings. It shows a score, what matches and what is missing. If no model answers, a rough word comparison is used and the page says so.

**Keyword match.** Lists up to 24 skills from the advert and shows which your profile covers. For a resume it also separates words that you could add, because your profile has them, from real gaps. It does not suggest adding a skill that your profile does not have. Names that are also ordinary words, such as Go, R, C and Excel, count only when they are written as a skill.

**Interview preparation.** Writes about 8 likely questions, with notes from your own experience, and questions to ask them. A note with a figure that the CV entry does not contain is left blank for you. Your own notes are saved with the questions. Writing new questions replaces them, after a warning.

**Apply for this job.** Links to Resume Lab, the cover letter page and Documents with the advert filled in.

## Limits

- The list shows up to 1,000 tracked jobs.
- Some job boards refuse to be read. Paste the description then.
- The fit score is a guide. It depends on how complete your profile and preferences are.
- Reminders are shown in the app. No email is sent.

## Tests

`npm run test:jobs` covers the routes with a database. `npm run test:unit` covers scoring. See [Testing](../testing.md).
