# Handoff: CV Assistant gap-filling round

_Written: 23 December 2026. Focus for next session: general continuation. PAUSED: do nothing until the user says CONTINUE._

**Start here:** 11 new features are written but uncommitted, unreviewed on screen and not live. First fix the two document faults in section 4, then do the visual review, then push and deploy.

## 1. Goal & Scope
- Find and fill gaps across the app, keep improving the resume and letter maker, refine the UI, and test in rounds.
- Features the user approved:
  - **Jobs:** plain copy for forms, Apply for me on tracked jobs, What is working view, calendar reminders.
  - **Documents:** edit words on the page, Word download, photo, copy a style from a picture.
  - **Extras:** finish runs with the tab shut, interview practice, new job alerts.
- Not chosen: contacts and referral notes. Do not build score targets, mass applying or a drag-and-drop editor.
- Constraints:
  - Push to `origin/main` is authorised. No attribution trailers. Never commit `.claude/launch.json`.
  - Never run tests or a dev server against the `MONGO_URI` in `cv-assistant/.env`, which is the live database.
  - Invented people only in AI tests, and no real job applications.

## 2. Current State & Changes Made
- **Live:** production was last deployed from `0abc03d`. `origin/main` code is `830a2a4` (CI passed, not deployed). Pushing does not deploy.
- **Uncommitted:** about 100 paths under `cv-assistant/`. A local-only snapshot is on branch `wip/gap-features-2026-12-23`; it is not pushed. The working files are the current copy.
- **Documents:** `src/lib/documents/{words,plain,docx,photo,look}.ts`, `src/components/documents/{EditWords,Pictures}.tsx`.
- **Jobs:** `src/lib/auto-apply/tracked-job.ts`, `src/lib/jobs/{outcomes,calendar}.ts`, `src/app/jobs/outcomes/`.
- **Alerts, practice, sweep:** `src/lib/search/alerts.ts`, `src/lib/jobs/interview-practice.ts`, `src/lib/cron/`, `src/app/api/cron/sweep/`, `vercel.json`.
- **Tests seen passing by me:** `tsc`, `test:jobs`, and all 165 document tests (`qa-run/tools/doc-tests.sh`).
- **Tests reported passing by the helpers, not rerun:** `test:cron`, `test:alerts`, `test:interview`, `test:search`, `tests/auto-apply/run-tests.ts`, `run-letter-tests.ts`, and `tests/jobs/{apply,outcomes,calendar}-tests.ts`.
- **Services:** all test servers and the throwaway MongoDB are stopped.

## 3. Key Decisions & Rationale
- NVIDIA stays first and Matilda writes the second draft. Source: the user's answer this session.
- Auto Apply should need as few clicks as possible, so Apply for me follows the last search's auto-send setting. Source: earlier user answer.
- The sweep never approves or submits an application. A stalled search with auto-approve on is ended with a message, not resumed.
- A two-column resume goes to forms as a one-column copy, because some PDF readers mixed up side by side columns in tests.

## 4. Failed Attempts & Gotchas
- **Invented claims in a letter (serious, open).** In test q01 the proof check timed out at 45 s (`src/lib/documents/agent.ts:30`), so the weaker check only warned. `src/lib/documents/run.ts:307` is where it runs. Plan: retry with another model, and never publish sentences nobody proved. The same letter begins a sentence with "It involved" after the sentence before was cut.
- **Ready-made design used too often (open).** Three design calls of 120 s failed in s4 and again in c3a. Likely cause, not confirmed for those calls: one hung NVIDIA model uses 66 s before the next is tried.
- **Smaller faults:**
  - c2a says a black background was not possible when it was. `checkAsk` (`src/lib/documents/planner.ts:328`) should check it in code.
  - The name on c2a is indented out of line.
- **Comparison is unfinished.** The new round has all 13 documents (`qa-run/rounds/new2`), the live version's round has 12 (`old2`, stopped to save credit). Neither has been judged, so do not claim the new version is better.
- **Unverified:**
  - Every new screen except the document page and its Photo and Copy a style dialogs. Edit words has not been opened in a browser.
  - A photo resume made by live models: the run was stopped during design.
  - Feedback quality in interview practice, the Vercel schedule, and the site calling itself to carry on work.
- Two test traps: run the photo test with `ONLY="photo"`, because it needs the test before it. In zsh, quote paths that contain `[id]`.

## 5. Next Steps
1. Fix the open faults in section 4 and rerun q01, s4, c3a and c2a.
2. Finish `old2` (`c2a-terminal` was cut short) and have two independent judges compare the rounds without knowing which is which.
3. Add npm scripts for the new `tests/jobs` files and `extras-tests.ts`. Add them and `test:cron`, `test:alerts` and `test:interview` to `.github/workflows/ci.yml`.
4. Add `CRON_SECRET=` to `.env.example`, and a `{ status: 1, leaseUntil: 1 }` index on `DocumentRun`.
5. Make the Apply for me text say when it will send on its own.
6. Run all suites, including `test:ledger`, `test:agent`, eslint and `npm run build`.
7. Review every new screen on a local copy: desktop, 375 px, dark mode and keyboard. Then run fresh testers.
8. Commit in sensible parts, push and check CI.
9. Set `CRON_SECRET` in Vercel production, deploy staged, promote, and check signed out.

Definition of done: faults fixed, all suites and CI pass, screens reviewed, features live, and the user told what is still limited.

## 6. Relevant Files & Skills
- Inspect first: `cv-assistant/docs/features/documents.md`, `cv-assistant/docs/deployment.md`, `cv-assistant/src/lib/documents/run.ts`.
- On this Mac only (git-ignored): `qa-run/tools/` (test kit), `qa-run/r2/` (audit findings), `reports/`, `.goal-loop/round2.jsonl` (next stage: Design).
- The local copies used by `round.sh` and the `cva-ui` server were in a temporary folder and must be made again: copy `cv-assistant`, and in its `.env` change `MONGO_URI` to a throwaway local MongoDB.
- Skills to load: `liam-skills:qa-tester` for the final testing, `liam-skills:frontend-skill` for the screen review.
