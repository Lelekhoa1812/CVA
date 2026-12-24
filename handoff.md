# Handoff: CV Assistant gap-filling round

_Written: 24 December 2026. State: the 11 approved features are live. Nothing is waiting on the user._

**Start here:** nothing is outstanding. `CRON_SECRET` is set in Vercel production and the sweep runs every 15 minutes (seen in the logs on 24 December 2026, answering 202).

## Current state
- `origin/main` holds the work and CI passed. Production (https://cva-pi.vercel.app) was deployed from commit `5eec520`. Pushing does not deploy.
- Deploy: `docs/deployment.md`. Staged build, wait for CI, promote, check signed out.
- Round 3 added: resume per job, no-reply flags, compare offers, reader preview, save from other sites, stalled-run fixes, keyboard fixes and document reply fixes.
- Features added earlier: one-column and Word copies, edit words on the page, photo, copy a style, Apply for me on tracked jobs, What is working, calendar reminders, finish stalled runs, interview practice, new job alerts.
- Choices to keep: NVIDIA first, Matilda second draft. The sweep never approves or submits an application.

## What was checked
- All test suites, `tsc`, eslint (warnings only), build and the agent test.
- Old against new on 13 invented requests, judged blind by two Haiku agents: new preferred in 10 and 8 cases, average 6.9 and 6.8 out of 10 against 5.4 and 6.0. Page fitting and name sizing were changed after that judging and were rechecked only on the newspaper and sidebar cases.
- Screens on desktop and at 375 px, editing words and interview feedback, on a local copy.
- Production: signed out only.

## Not checked
- Any signed-in use of the live site, whether the scheduled sweep finishes a real stalled run or alert, calendar links in real calendars, the Word file in Microsoft Word, real application systems.
- A full keyboard pass at 375 px, the bookmark on real job sites, and the reply fixes made after the last document rerun (covered by tests only).

## Known limits
- NVIDIA models often do not answer in time, so a ready-made design is still possible.
- A very full one-page resume drops lines. Say "keep the ... wording" to protect some. The reply says how many went.
- A terminal or newspaper request can still be followed only in part.
- Rewritten resume lines and letter sentences are now fact-checked one by one. Small embellishments still get through: an independent reader found 3 minor ones in 5 documents (a current job said to cover 'health and finance', 'retail stores', 'monthly' information).
- When most of a written letter is invented, the letter falls back to plain profile lines, which read stiffly.
- Names in Chinese and other scripts the fonts lack cannot be printed.
- Logging out does not revoke the token. Rate limits are per server instance.

## For the user
- A test helper printed the `GEMINI_API` value into local output. Rotate that key; the app does not use that entry.
- NVIDIA keys 7, 8 and 9 returned 401. `nemotron-3-ultra` returned 404 on keys 1 to 6 and was taken out of routing.
- Mistral returned 402 (credit). Matilda and FreeRouter data terms are unchecked.

## Local only
`qa-run/tools/` (test kit, git-ignored). Copies of the app for testing are made in a temporary folder with `MONGO_URI` pointed at a throwaway local database. Never test against the `MONGO_URI` in `cv-assistant/.env`.
