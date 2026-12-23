# Handoff: CV Assistant gap-filling round

_Written: 24 December 2026. State: the 11 approved features are live. One setting is waiting on the user._

**Start here:** ask whether to add `CRON_SECRET` in Vercel production. Without it `/api/cron/sweep` answers 401, so runs left by a closed tab do not finish by themselves and job alerts are not checked on a schedule.

## Current state
- `origin/main` holds the work and CI passed. Production (https://cva-pi.vercel.app) was deployed from commit `279565f`. Pushing does not deploy.
- Deploy: `docs/deployment.md`. Staged build, wait for CI, promote, check signed out.
- Features added: one-column and Word copies, edit words on the page, photo, copy a style, Apply for me on tracked jobs, What is working, calendar reminders, finish stalled runs, interview practice, new job alerts.
- Choices to keep: NVIDIA first, Matilda second draft. The sweep never approves or submits an application.

## What was checked
- All test suites, `tsc`, eslint (warnings only), build and the agent test.
- Old against new on 13 invented requests, judged blind by two Haiku agents: new preferred in 10 and 8 cases, average 6.9 and 6.8 out of 10 against 5.4 and 6.0. Page fitting and name sizing were changed after that judging and were rechecked only on the newspaper and sidebar cases.
- Screens on desktop and at 375 px, editing words and interview feedback, on a local copy.
- Production: signed out only.

## Not checked
- Any signed-in use of the live site, the Vercel schedule, calendar links in real calendars, the Word file in Microsoft Word, real application systems.
- A full keyboard pass, the job alert switch and Home actions.

## Known limits
- NVIDIA models often do not answer in time, so a ready-made design is still possible.
- A very full one-page resume drops lines. Say "keep the ... wording" to protect some. The reply says how many went.
- A terminal or newspaper request can still be followed only in part.
- Logging out does not revoke the token. Rate limits are per server instance.

## For the user
- A test helper printed the `GEMINI_API` value into local output. Rotate that key; the app does not use that entry.
- Mistral returned 402 (credit). Matilda and FreeRouter data terms are unchecked.

## Local only
`qa-run/tools/` (test kit, git-ignored). Copies of the app for testing are made in a temporary folder with `MONGO_URI` pointed at a throwaway local database. Never test against the `MONGO_URI` in `cv-assistant/.env`.
